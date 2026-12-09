import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const domains = ['routesAndControls','functionsAndCommands','financialInvariants','databaseAndApi','webStorage','androidStorage','backupEncoder','restoreDecoder','contracts','dependencies','security','sync','reports','tests'];
const statuses = new Set(['mapped','partial','missing','deferred','not-applicable']);
const cleanPath = /^(?:[\w.@+-]+\/)*[\w.@+-]+$/;
const safePath = p => typeof p === 'string' && cleanPath.test(p) && !p.split('/').some(x => x === '.' || x === '..');
const product = p => /^(src|android|supabase|public|pwa|vendor)\//.test(p) && !/\.(?:test|spec)\.[cm]?[jt]sx?$|\/(?:androidTest|test)\//.test(p);

export function inspect(registry, readTrackedText, changed = [], { scenarios, changeEvidence, controlIds } = {}) {
  const domainDispositions = {};
  const findings = [], owners = new Map(), seen = new Set(), memo = new Map();
  const add = (code, feature, field, detail) => findings.push({code, feature, field, detail});
  const read = path => {
    if (!memo.has(path)) memo.set(path, readTrackedText(path));
    return memo.get(path);
  };
  if (registry.schema !== 1 || !Array.isArray(registry.features) || registry.features.length === 0) throw Error('Invalid OMAIR registry schema');
  for (const item of registry.features) {
    const id = item.id;
    if (typeof id !== 'string' || !/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(id) || seen.has(id)) {
      add('INVALID_FEATURE_ID', null, null, String(id));
      continue;
    }
    seen.add(id);
    if (scenarios && !Array.isArray(item.scenarioCandidates)) add('MISSING_SCENARIO_IDS',id,'tests','Explicit candidate list required');
    for (const sid of item.scenarioCandidates ?? []) {
      if (scenarios && !scenarios.has(sid)) add('UNKNOWN_SCENARIO',id,'tests',String(sid));
    }
    for (const field of domains) {
      const m = item.domains?.[field];
      if (!m || !statuses.has(m.status) || typeof m.note !== 'string' || !m.note.trim() ||
          !Array.isArray(m.refs) || (m.status === 'mapped' && m.refs.length === 0)) {
        add('MISSING_DISPOSITION',id,field,'Every domain needs an explicit evidence disposition');
        continue;
      }
      domainDispositions[m.status] = (domainDispositions[m.status] ?? 0) + 1;
      for (const ref of m.refs) {
        if (ref.control && (field !== 'routesAndControls' ||
            (controlIds && !controlIds.has(ref.path+'#'+ref.control)))) {
          add('UNKNOWN_CONTROL',id,field,ref.path+'#'+ref.control);
        }
        if (!safePath(ref.path) || typeof ref.anchor !== 'string' || !ref.anchor.trim()) {
          add('INVALID_REFERENCE',id,field, String(ref.path)); continue;
        }
        if (field === 'tests' && !/(?:^pwa\/worker-check\.mjs$|^scripts\/khata-native-symbols-test\.py$|\.(?:test|spec)\.[cm]?[jt]sx?$|\/(?:__tests__|androidTest|test)\/|(?:^|\/)verify-[\w-]+\.mjs$)/.test(ref.path)) {
          add('INVALID_TEST_PATH',id,field,ref.path); continue;
        }
        const source = read(ref.path);
        if (source === null || !source.includes(ref.anchor)) {
          add('STALE_REFERENCE',id,field,ref.path+' :: '+ref.anchor); continue;
        }
        if (!owners.has(ref.path)) owners.set(ref.path,new Set());
        owners.get(ref.path).add(id);
      }
    }
  }
  for (const path of [...new Set(changed)].sort()) if (product(path)) {
    if (!owners.has(path)) add('UNACCOUNTED_CHANGED_FILE',null,null,path);
    if (changeEvidence && !Object.hasOwn(changeEvidence,path)) add('NO_TEST_WITH_CHANGE_LINK',null,null,path);
  }
  return {mode:'report-only', status:findings.length?'FINDINGS':'VALID_REGISTRY_FORMAT_AND_REFERENCES',
    meaning:'Static integrity only; partial, missing, and deferred dispositions are not runtime passes',
    domainDispositions, featureCount:seen.size,
    trackedReferenceFiles:owners.size, changedProductFiles:[...new Set(changed.filter(product))].sort(), findings};
}

function git(...args) { return execFileSync('git',args,{encoding:'utf8',maxBuffer:32*1024*1024}); }
function run() {
  const [file, out, base, head] = process.argv.slice(2);
  if (!file || !out || Boolean(base)!==Boolean(head)) throw Error('Usage: architecture.mjs REGISTRY OUTPUT [BASE HEAD]');
  const registry = JSON.parse(readFileSync(file,'utf8'));
  const parseHash = x => {
    if (!/^[a-f0-9]{40}$/.test(x)) throw Error('Expected exact commit SHA');
    return git('rev-parse','--verify',x+'^{commit}').trim();
  };
  const tree = head ? parseHash(head) : null;
  const baseline = base && base !== '-' ? parseHash(base) : null;
  const files = new Set(git('ls-files','-z',...(tree?[]:['--cached','--others','--exclude-standard'])).split('\0'));
  const read = p => {
    if (!tree && !files.has(p)) return null;
    try { return tree ? git('show',tree+':'+p) : readFileSync(p,'utf8'); } catch { return null; }
  };
  const changed = tree && !baseline ? [] : baseline ? git('diff','--name-only','--no-renames','-z',baseline,tree,'--').split('\0').filter(Boolean)
    : [...new Set([...git('diff','--name-only','--no-renames','-z','HEAD','--').split('\0'), ...git('ls-files','--others','--exclude-standard','-z').split('\0')])].filter(Boolean);
  const load = p => JSON.parse(read(p) ?? 'null');
  const scenarios = new Set(load('scripts/web-e2e/acceptance.json').scenarios.map(row=>row.id));
  const changeEvidence = load('scripts/web-e2e/change-evidence.json').files;
  const controlIds = new Set(load('scripts/web-e2e/controls.json').files
    .flatMap(file=>file.controls.map(control=>file.source+'#'+control.id)));
  const result = {...inspect(registry,read,changed,{scenarios,changeEvidence,controlIds}),head:tree??git('rev-parse','HEAD').trim(),base:baseline,source:tree?'commit':'working-tree'};
  mkdirSync(dirname(out),{recursive:true});
  writeFileSync(out, JSON.stringify(result,null,2)+'\n');
  console.log('OMAIR report-only: '+result.status+'; '+result.findings.length+' finding(s)');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run();
