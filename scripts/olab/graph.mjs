import { posix } from 'node:path';
import { inspect } from '../omair/architecture.mjs';

const REG = 'scripts/omair/registry.json';
const OWNERSHIP = 'scripts/omair/control-features.json';
const CONTROLS = 'scripts/web-e2e/controls.json';
const EVIDENCE = 'scripts/web-e2e/change-evidence.json';
const SCENARIOS = [
  'scripts/web-e2e/acceptance.json',
  'scripts/web-e2e/database-cases.json',
  'scripts/web-e2e/khata-database-cases.json',
];
const RULES = 'scripts/olab/rules.json';
const CRITICAL_DOMAINS = new Set([
  'contracts', 'databaseAndApi', 'financialInvariants', 'security',
  'sync', 'webStorage', 'androidStorage', 'backupEncoder', 'restoreDecoder',
]);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const keySort = (a, b) => compare(JSON.stringify(a), JSON.stringify(b));
const unique = arr => [...new Set(arr)].sort(compare);
const sorted = arr => arr.sort(keySort);
function uniqueRows(arr) {
  const keyed = new Map(arr.map(row => [JSON.stringify(row), row]));
  return [...keyed.keys()].sort(compare).map(key => keyed.get(key));
}
const list = x => Array.isArray(x) ? x : [];
const isPath = x => typeof x === 'string' && x.length > 0 && !posix.isAbsolute(x) &&
  !x.split('/').some(p => ['.', '..', ''].includes(p));
const nodeLanguage = new Set(['ts', 'tsx', 'js', 'jsx', 'typescript', 'javascript', 'css', 'scss', 'json']);
const extensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css'];
const substitutions = {
  '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'],
};

function relativeTargets(from, specifier, tracked) {
  const raw = posix.normalize(posix.join(posix.dirname(from), specifier));
  if (!isPath(raw)) return [];
  const ext = posix.extname(raw);
  const substitutes = (substitutions[ext] ?? []).map(x => raw.slice(0, -ext.length) + x);
  const forms = ext ? substitutes : [
    ...extensions.map(x => raw + x), ...extensions.map(x => posix.join(raw, 'index' + x)),
  ];
  // A tracked extensionless token wins. Ambiguous source/build pairs are not guessed.
  if (!ext && tracked.has(raw)) return [raw];
  return unique([raw, ...forms].filter(p => tracked.has(p)));
}

function importEdge(file, entry, tracked) {
  const { specifier, kind } = entry;
  if (typeof specifier !== 'string' || !specifier) return {};
  const base = { from: file.path, kind, ...(Number.isInteger(entry.line) ? { line: entry.line } : {}) };
  if (!nodeLanguage.has(String(file.language).toLowerCase())) {
    return { unresolved: { ...base, specifier, reason: 'non-Node language resolver not implemented' } };
  }
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
    // Node built-ins/external modules are not graph nodes; aliases, URI
    // schemes and bare package IDs are not presumed runtime dependencies.
    return { external: { ...base, specifier, certainty: 'unknown' } };
  }
  const targets = relativeTargets(file.path, specifier, tracked);
  if (targets.length === 1) {
    const certainty = kind === 'require-candidate' ? 'inferred' : 'static';
    return { edge: { ...base, to: targets[0], certainty } };
  }
  return { unresolved: { ...base, specifier,
    reason: targets.length ? 'ambiguous relative module' : 'unresolved relative module', candidates: targets } };
}

function associationRows(registries) {
  const rows = [];
  for (const feature of list(registries[REG]?.features)) {
    if (typeof feature?.id !== 'string') continue;
    const scenarios = unique(list(feature.scenarioCandidates).filter(x => typeof x === 'string'));
    for (const [domain, fields] of Object.entries(feature.domains ?? {})) {
      for (const ref of list(fields?.refs)) {
        if (!isPath(ref?.path)) continue;
        rows.push({ path: ref.path, feature: feature.id, domain, disposition: fields.status ?? 'unknown',
          ...(ref.anchor ? { anchor: ref.anchor } : {}), ...(ref.control ? { control: ref.control } : {}),
          scenarios, certainty: 'registered', registry: REG });
      }
    }
  }
  for (const row of list(registries[OWNERSHIP]?.associations)) {
    if (typeof row?.control !== 'string') continue;
    const idx = row.control.lastIndexOf('#');
    const path = row.control.slice(0, idx);
    if (idx < 1 || !isPath(path)) continue;
    for (const feature of list(row.features).filter(x => typeof x === 'string')) {
      rows.push({ path, feature, domain: 'routesAndControls', disposition: 'association',
        control: row.control.slice(idx + 1), certainty: 'registered', registry: OWNERSHIP });
    }
  }
  return uniqueRows(rows);
}

function scenarioRows(registries) {
  return SCENARIOS.flatMap(registry =>
    list(registries[registry]?.scenarios ?? registries[registry]).flatMap(row =>
      typeof row?.id !== 'string' ? [] : [{
        id: row.id, registry, ...(isPath(row.spec) ? { path: row.spec } : {}),
        ...(typeof row.evidence === 'string' ? { evidence: row.evidence } : {}),
      }]));
}

function neighbours(nodes, edges, reverse = false) {
  const adj = new Map(nodes.map(x => [x, new Set()]));
  for (const { from, to } of edges) {
    const a = reverse ? to : from;
    const b = reverse ? from : to;
    adj.get(a)?.add(b);
  }
  return new Map([...adj].map(([node, dest]) => [node, [...dest].sort(compare)]));
}

// Iterative Kosaraju keeps deeply chained imported modules off the JS stack.
function components(nodes, edges) {
  const out = neighbours(nodes, edges);
  const back = neighbours(nodes, edges, true);
  const seen = new Set();
  const order = [];
  for (const root of nodes) {
    if (seen.has(root)) continue;
    const stack = [{ node: root, offset: 0 }];
    seen.add(root);
    while (stack.length) {
      const frame = stack.at(-1);
      const next = out.get(frame.node)[frame.offset++];
      if (next === undefined) { order.push(stack.pop().node); continue; }
      if (!seen.has(next)) { seen.add(next); stack.push({ node: next, offset: 0 }); }
    }
  }
  seen.clear();
  const found = [];
  while (order.length) {
    const root = order.pop();
    if (seen.has(root)) continue;
    const group = [];
    const stack = [root];
    seen.add(root);
    while (stack.length) {
      const node = stack.pop();
      group.push(node);
      for (const prev of back.get(node)) {
        if (!seen.has(prev)) { seen.add(prev); stack.push(prev); }
      }
    }
    if (group.length > 1 || out.get(root).includes(root)) found.push(group.sort(compare));
  }
  return sorted(found);
}

function referenceCandidates(file) {
  const lookup = new Map();
  for (const symbol of list(file.symbols)) {
    if (typeof symbol?.name !== 'string' || typeof symbol?.id !== 'string') continue;
    if (!lookup.has(symbol.name)) lookup.set(symbol.name, []);
    lookup.get(symbol.name).push(symbol.id);
  }
  return list(file.references).flatMap(ref => {
    if (typeof ref?.name !== 'string' || !ref.name) return [];
    const candidates = unique(lookup.get(ref.name) ?? []);
    // Names alone cannot distinguish imported bindings, scope shadowing,
    // dynamically selected methods, or renamed exports.
    return [{ path: file.path, name: ref.name, kind: ref.kind ?? 'reference',
      ...(Number.isInteger(ref.line) ? { line: ref.line } : {}),
      candidates, certainty: candidates.length ? 'inferred' : 'unknown' }];
  });
}

function contractCandidates(files) {
  const subjects = new Map();
  const bridge = 'native-bridge', data = 'sql-relation', api = 'api-operation';
  const referenceKind = new Map([
    ['native-bridge-call-candidate', [bridge, 'uses']], ['native-bridge-decl-candidate', [bridge, 'declarations']],
    ['api-operation-candidate', [api, 'uses']], ['sql-read-candidate', [data, 'uses']],
    ['sql-write-candidate', [data, 'uses']],
  ]);
  function add(family, side, name, row) {
    if (typeof name !== 'string' || !name) return;
    const key = JSON.stringify([family, name]);
    if (!subjects.has(key)) subjects.set(key, { family, name, uses: [], declarations: [] });
    subjects.get(key)[side].push(row);
  }
  for (const file of files) {
    for (const { name, kind, line } of list(file.references)) {
      const type = referenceKind.get(kind);
      if (type) add(...type, name, { path: file.path, kind, line });
    }
    if (file.language === 'sql') {
      for (const { name, kind, start: line } of list(file.symbols)) {
        if (['create-table', 'create-view', 'create-materialized-view'].includes(kind)) {
          add(data, 'declarations', name, { path: file.path, kind, line });
        }
      }
    }
  }
  return sorted([...subjects.values()].map(row => ({
    ...row, uses: uniqueRows(row.uses), declarations: uniqueRows(row.declarations),
    certainty: row.uses.length && row.declarations.length ? 'inferred' : 'unknown',
  })));
}

export function buildGraph(files, registries = {}) {
  const nodes = unique(files.map(file => file.path));
  const tracked = new Set(nodes);
  const edges = [], unresolved = [], externals = [], symbolCandidates = [], unknowns = [];
  for (const file of files) {
    for (const entry of list(file.imports)) {
      const found = importEdge(file, entry, tracked);
      if (found.edge) edges.push(found.edge);
      if (found.unresolved) unresolved.push(found.unresolved);
      if (found.external) externals.push(found.external);
    }
    symbolCandidates.push(...referenceCandidates(file));
    for (const detail of list(file.unknowns)) {
      if (typeof detail === 'string') unknowns.push({ path: file.path, detail, certainty: 'unknown' });
    }
  }
  return {
    nodes, edges: uniqueRows(edges), cycles: components(nodes, edges.filter(e => e.certainty === 'static')),
    unresolved: uniqueRows(unresolved), externals: uniqueRows(externals),
    symbolCandidates: uniqueRows(symbolCandidates), unknowns: uniqueRows(unknowns),
    contractCandidates: contractCandidates(files),
    associations: associationRows(registries), scenarios: uniqueRows(scenarioRows(registries)),
    evidence: sorted(Object.entries(registries[EVIDENCE]?.files ?? {}).map(([path, entry]) => ({
      path, blob: entry?.blob ?? null, tests: unique(list(entry?.tests).filter(x => typeof x === 'string')),
      scenarios: unique(list(entry?.scenarios).filter(x => typeof x === 'string')),
      certainty: 'registered',
    }))),
  };
}

function traverse(nodes, edges, target, reversed) {
  const adj = neighbours(nodes, edges, reversed);
  const dist = new Map([[target, 0]]);
  const queue = [target];
  for (let i = 0; i < queue.length; i++) {
    const x = queue[i];
    for (const y of adj.get(x)) {
      if (!dist.has(y)) { dist.set(y, 1 + dist.get(x)); queue.push(y); }
    }
  }
  return {
    direct: queue.slice(1).filter(x => dist.get(x) === 1).sort(compare),
    indirect: queue.slice(1).filter(x => dist.get(x) > 1).sort(compare),
  };
}

/** File impact; path#id optionally identifies a symbol for the same conservative file-level traversal. */
export function impact(graph, target) {
  const idx = graph.nodes.includes(target) ? -1 : target.lastIndexOf('#');
  const path = idx < 0 ? target : target.slice(0, idx);
  const symbol = idx < 0 ? undefined : target.slice(idx + 1);
  if (!graph.nodes.includes(path)) throw Error('Impact target is not tracked: ' + path);
  const staticEdges = graph.edges.filter(e => e.certainty === 'static');
  const dependencies = traverse(graph.nodes, staticEdges, path, false);
  const consumers = traverse(graph.nodes, staticEdges, path, true);
  const affected = new Set([path, ...consumers.direct, ...consumers.indirect]);
  const associations = graph.associations.filter(row => affected.has(row.path));
  const features = new Set(associations.map(row => row.feature));
  const related = graph.associations.filter(row => features.has(row.feature));
  const evidence = graph.evidence.filter(row => affected.has(row.path));
  const knownPaths = new Set(graph.nodes);
  const knownScenarios = new Set(graph.scenarios.map(x => x.id));
  const testCandidates = unique([...evidence.flatMap(x => x.tests),
    ...related.filter(x => x.domain === 'tests').map(x => x.path)]);
  const scenarioCandidates = unique([...evidence.flatMap(x => x.scenarios), ...related.flatMap(x => x.scenarios)]);
  return { path, ...(symbol !== undefined ? { symbol } : {}), dependencies, consumers, associations,
    advisoryTests: testCandidates.filter(x => knownPaths.has(x)),
    advisoryScenarios: scenarioCandidates.filter(x => knownScenarios.has(x)),
    unverifiedEvidence: { tests: testCandidates.filter(x => !knownPaths.has(x)),
      scenarios: scenarioCandidates.filter(x => !knownScenarios.has(x)) },
    reviewBoundaries: uniqueRows(associations.filter(row => CRITICAL_DOMAINS.has(row.domain))),
    unresolved: graph.unresolved.filter(row => affected.has(row.from)),
    candidateEdges: graph.edges.filter(e => e.certainty !== 'static' && (affected.has(e.from) || affected.has(e.to))),
    contractCandidates: graph.contractCandidates.filter(row =>
      [...row.uses, ...row.declarations].some(endpoint => affected.has(endpoint.path))),
    dynamic: graph.unknowns.filter(row => affected.has(row.path)),
    scope: 'static file-level traversal; symbol targets do not imply an exact call graph; tests are advisory and unexecuted',
  };
}

function showDuplicates(items, code, findings) {
  const seen = new Set();
  for (const id of items) {
    if (seen.has(id)) findings.push({ code, detail: id });
    seen.add(id);
  }
}

function validPrefix(x) {
  return typeof x === 'string' && (x.endsWith('/') ? isPath(x.slice(0, -1)) : isPath(x));
}
function within(value, prefix) {
  return value === prefix || value.startsWith(prefix.endsWith('/') ? prefix : prefix + '/');
}

/** Only owner-reviewed static rules, never inferred prohibition from names or matching text. */
function explicitRules(rules, edges, readText, findings) {
  if (rules === undefined) return;
  if (rules?.schema !== 1 || !Array.isArray(rules.boundaries) || !Array.isArray(rules.protectedAssertions)) {
    findings.push({ code: 'INVALID_BOUNDARY_RULE_SCHEMA' });
    return;
  }
  for (const rule of rules.boundaries) {
    if (!validPrefix(rule?.from) || !validPrefix(rule?.denyTo) || !rule.id || !rule.reason) {
      findings.push({ code: 'INVALID_BOUNDARY_RULE', detail: String(rule?.id) });
      continue;
    }
    for (const edge of edges) {
      if (within(edge.from, rule.from) && within(edge.to, rule.denyTo)) {
        const code = edge.certainty === 'static' ? 'EXPLICIT_STATIC_BOUNDARY_VIOLATION' : 'POSSIBLE_STATIC_BOUNDARY_VIOLATION';
        findings.push({ code, rule: rule.id, from: edge.from, to: edge.to });
      }
    }
  }
  for (const rule of rules.protectedAssertions) {
    if (!isPath(rule?.path) || typeof rule.contains !== 'string' || !rule.contains || !rule.id || !rule.reason) {
      findings.push({ code: 'INVALID_PROTECTED_ASSERTION', detail: String(rule?.id) });
    } else if (typeof readText !== 'function') {
      findings.push({ code: 'PROTECTED_ASSERTION_NOT_CHECKED', rule: rule.id, path: rule.path });
    } else if (!readText(rule.path)?.includes(rule.contains)) {
      findings.push({ code: 'APPROVED_SOURCE_ASSERTION_CHANGED', rule: rule.id, path: rule.path });
    }
  }
}

function evidenceFindings(graph, blobs, changed, findings) {
  const scenarioIds = new Set(graph.scenarios.map(s => s.id));
  for (const row of graph.evidence) {
    const current = blobs.get(row.path);
    if (!current || current !== row.blob) {
      findings.push({ code: changed.has(row.path) ? 'CHANGED_SOURCE_EVIDENCE_STALE' : 'HISTORICAL_EVIDENCE_NOT_CURRENT',
        path: row.path, declared: row.blob, actual: current ?? null });
    }
    for (const path of row.tests) {
      if (!blobs.has(path)) findings.push({ code: 'DANGLING_DECLARED_TEST', source: row.path, path });
    }
    for (const id of row.scenarios) {
      if (!scenarioIds.has(id)) findings.push({ code: 'DANGLING_DECLARED_SCENARIO', source: row.path, detail: id });
    }
  }
}

/**
 * Layer on the canonical OMAIR validator; no rule is promoted to a release
 * gate here. `readText` must read the immutable head tree, not a worktree.
 * `changes` accepts either path strings or records with path/oldPath.
 */
export function drift(graph, files, registries, changes = [], readText) {
  const findings = [];
  const filesByPath = new Map(files.map(f => [f.path, f]));
  const blobs = new Map(files.map(f => [f.path, f.oid]));
  const changed = new Set(changes.flatMap(c => typeof c === 'string' ? [c] :
    [c?.path, c?.beforePath, c?.oldPath]).filter(isPath));
  const currentChanged = [...changed].filter(p => blobs.has(p));
  const controls = list(registries[CONTROLS]?.files).flatMap(file =>
    list(file.controls).map(control => file.source + '#' + control.id));
  showDuplicates(controls, 'DUPLICATE_CONTROL_ID', findings);
  showDuplicates(scenarioRows(registries).map(x => x.id), 'DUPLICATE_SCENARIO_ID', findings);
  showDuplicates(list(registries[REG]?.features).map(x => String(x?.id)), 'DUPLICATE_FEATURE_ID', findings);
  for (const ref of graph.associations) {
    if (!blobs.has(ref.path)) findings.push({ code: 'UNTRACKED_MAPPED_PATH', path: ref.path, feature: ref.feature });
  }
  for (const scene of graph.scenarios) {
    if (scene.path && !blobs.has(scene.path)) findings.push({ code: 'UNTRACKED_SCENARIO_PATH', id: scene.id, path: scene.path });
  }
  evidenceFindings(graph, blobs, changed, findings);
  explicitRules(registries[RULES], graph.edges, readText, findings);
  let legacy;
  if (registries[REG] && typeof readText === 'function') {
    try {
      legacy = inspect(registries[REG], p => blobs.has(p) ? readText(p) ?? null : null, currentChanged, {
        scenarios: new Set(list(registries[SCENARIOS[0]]?.scenarios).map(row => row.id)),
        changeEvidence: registries[EVIDENCE]?.files, controlIds: new Set(controls),
        controlFeatures: registries[OWNERSHIP],
        readTrackedBlob: path => /^100(?:644|755)$/u.test(filesByPath.get(path)?.mode??'') ? blobs.get(path) : null,
      });
    } catch (error) {
      findings.push({ code: 'OMAIR_REGISTRY_INVALID', detail: error.message });
    }
  }
  if (!legacy) legacy = { status: 'NOT_CHECKED', meaning: 'immutable source reader and canonical registry required' };
  const reviewCandidates = uniqueRows(graph.associations
    .filter(r => changed.has(r.path) && CRITICAL_DOMAINS.has(r.domain))
    .map(({ path, feature, domain, disposition }) => ({ path, feature, domain, disposition,
      certainty: 'registered', reason: 'tracked source changed within registered contract/ownership domain; semantic review required' })));
  return { mode: 'report-only', findings: uniqueRows(findings), reviewCandidates, legacy,
    unknown: 'Dynamic runtime writes, activation, trust and coverage require explicit inspected rules or observed evidence; no graph inference establishes compliance.' };
}
