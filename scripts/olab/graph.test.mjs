import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGraph, drift, impact } from './graph.mjs';

const EVIDENCE = 'scripts/web-e2e/change-evidence.json';
const REGISTRY = 'scripts/omair/registry.json';
const CONTROLS = 'scripts/web-e2e/controls.json';
const RULES = 'scripts/olab/rules.json';
const SCENARIOS = 'scripts/web-e2e/acceptance.json';

function file(path, imports = [], extra = {}) {
  return {
    path, oid: 'sha:' + path, language: 'TypeScript', symbols: [], references: [],
    imports: imports.map((specifier, i) => ({ specifier, kind: 'import', line: i + 1 })),
    unknowns: [], ...extra,
  };
}

test('imports, cycles and impact retain direct vs transitive paths without counting the root', () => {
  const files = [
    file('src/app.ts', ['./ledger.js', './ambiguous', '../absent', 'node:fs']),
    file('src/ledger.ts', ['./detail.ts']),
    file('src/detail.ts', ['./ledger']),
    file('src/other.ts', ['./app']),
    file('src/ambiguous.ts'), file('src/ambiguous.tsx'),
    file('src/self.ts', ['./self.ts']),
  ];
  const g = buildGraph(files);
  assert.deepEqual(buildGraph(files.toReversed()), g);
  assert.deepEqual(g.cycles, [['src/detail.ts','src/ledger.ts'],['src/self.ts']]);
  assert.equal(g.externals[0].specifier, 'node:fs');
  assert.equal(g.externals[0].certainty, 'unknown');
  assert.deepEqual(g.unresolved.map(x => x.reason).sort(), ['ambiguous relative module', 'unresolved relative module']);
  assert.equal(g.edges.every(e => e.certainty === 'static'), true);
  assert.deepEqual(impact(g, 'src/ledger.ts#write').consumers, {
    direct: ['src/app.ts','src/detail.ts'], indirect: ['src/other.ts'],
  });
  assert.deepEqual(impact(g, 'src/app.ts').dependencies, {
    direct: ['src/ledger.ts'], indirect: ['src/detail.ts'],
  });
  assert.throws(() => impact(g, 'src/absent.ts'), /not tracked/);
});

test('name candidates, non-Node module resolution and dynamic imports are never promoted to confirmed calls', () => {
  const g = buildGraph([
    file('src/index.ts', [], { symbols: [{ id: 'local', name: 'notify' }],
      references: [{ name: 'notify', kind:'call', line: 2 }, { name: 'ws.send', kind:'call',line:3 }],
      unknowns: ['dynamic import expression'] }),
    file('tools/main.py', ['./index'], { language: 'Python' }),
  ]);
  assert.deepEqual(g.edges, []);
  assert.equal(g.symbolCandidates.find(x => x.name === 'notify').certainty, 'inferred');
  assert.equal(g.symbolCandidates.find(x => x.name === 'ws.send').certainty, 'unknown');
  assert.deepEqual(g.unknowns, [{ path: 'src/index.ts', detail: 'dynamic import expression', certainty: 'unknown' }]);
  assert.match(g.unresolved[0].reason, /non-Node/);
});

test('contract review and advisory evidence follow their registered exact scope', () => {
  const registry = { schema: 1, features: [{
    id: 'FINANCE', scenarioCandidates: ['local-test-01'],
    domains: {
      databaseAndApi: { status: 'mapped', note: 'Scoped actual contract.', refs: [{ path: 'src/ledger.ts', anchor: 'postExact' }] },
      tests: { status: 'mapped', note: 'Existing tests.', refs: [{ path: 'src/ledger.test.ts', anchor: 'minor units' }] },
    },
  }] };
  const files = [
    file('src/ledger.ts'), file('src/ui.ts', ['./ledger.ts']), file('src/ledger.test.ts', ['./ledger.ts']),
  ];
  const registries = {
    [REGISTRY]: registry,
    [CONTROLS]: { files: [{ source: 'src/ui.ts', controls: [{ id: 'duplicate' }, { id: 'duplicate' }] }] },
    [SCENARIOS]: { scenarios: Array.from({length:2}, () => ({ id: 'local-test-01', spec: 'src/ledger.test.ts' })) },
    [EVIDENCE]: { files: { 'src/ledger.ts': {
      blob: 'old SHA', tests: ['src/ledger.test.ts', 'src/missing.test.ts'], scenarios: ['local-test-01','wrong-id'],
    } } },
  };
  const g = buildGraph(files, registries);
  assert.deepEqual(impact(g, 'src/ledger.ts').advisoryTests, ['src/ledger.test.ts']);
  assert.deepEqual(impact(g, 'src/ledger.ts').advisoryScenarios, ['local-test-01']);
  assert.deepEqual(impact(g, 'src/ledger.ts').unverifiedEvidence, { tests: ['src/missing.test.ts'], scenarios: ['wrong-id'] });
  const d = drift(g, files, registries, [{ path: 'src/ledger.ts' }], () => null);
  const codes = d.findings.map(x => x.code);
  assert.ok(codes.includes('CHANGED_SOURCE_EVIDENCE_STALE'));
  assert.ok(codes.includes('DANGLING_DECLARED_TEST'));
  assert.ok(codes.includes('DANGLING_DECLARED_SCENARIO'));
  assert.ok(codes.includes('DUPLICATE_CONTROL_ID'));
  assert.ok(codes.includes('DUPLICATE_SCENARIO_ID'));
  assert.ok(d.legacy.findings.some(x => x.code === 'STALE_REFERENCE'));
  assert.ok(d.reviewCandidates.some(x => x.domain === 'databaseAndApi'));
  assert.equal(drift(g, files, registries).legacy.status, 'NOT_CHECKED');
  assert.ok(drift(g, files, registries).findings.some(x => x.code === 'HISTORICAL_EVIDENCE_NOT_CURRENT'));
});

test('only explicit reviewed structural rules classify a boundary or protected assertion', () => {
  const files = [file('src/ui/main.ts', ['../ledger/write']), file('src/ledger/write.ts')];
  const registries = { [RULES]: { schema: 1, boundaries: [
    { id: 'BOUND-01', from: 'src/ui', denyTo: 'src/ledger', reason: 'Explicit review fixture.' },
  ], protectedAssertions: [
    { id: 'OFF-01', path:'src/ui/main.ts', contains:'enabled: false', reason:'Explicit review fixture.' },
  ] } };
  const graph = buildGraph(files, registries);
  assert.deepEqual(drift(graph, files, {}, []).findings, []);
  const d = drift(graph, files, registries, [], () => 'enabled: true');
  assert.deepEqual(d.findings.map(x => x.code), ['APPROVED_SOURCE_ASSERTION_CHANGED','EXPLICIT_STATIC_BOUNDARY_VIOLATION']);
});

test('bridge and SQL candidate joins do not assert binding; shadowable require cannot prove a cycle', () => {
  const files = [
    file('src/bridge.ts', [], {
      imports: [{kind:'require-candidate',specifier:'./service',line:1}],
      references: [
        {kind:'native-bridge-call-candidate', name:'NativeStorage',line:2},
        {kind:'api-operation-candidate', name:'save-entry',line:3},
      ],
    }),
    file('src/service.ts', ['./bridge']),
    file('android/Storage.java', [], {
      language:'java', references:[{kind:'native-bridge-decl-candidate',name:'NativeStorage',line:1}],
    }),
    file('supabase/init.sql', [], {
      language:'sql', symbols:[{kind:'create-table',name:'public.entry',start:1}],
    }),
    file('supabase/writer.sql', [], {
      language:'sql', references:[{kind:'sql-write-candidate',name:'public.entry',line:1}],
    }),
  ];
  const g = buildGraph(files);
  assert.deepEqual(g.cycles, []);
  assert.equal(g.edges.find(e => e.kind === 'require-candidate').certainty, 'inferred');
  assert.deepEqual(impact(g, 'src/bridge.ts').dependencies.direct, []);
  assert.equal(impact(g, 'src/bridge.ts').candidateEdges.length, 1);
  const bridge = g.contractCandidates.find(c => c.family === 'native-bridge');
  assert.equal(bridge.certainty, 'inferred');
  assert.equal(bridge.declarations[0].path, 'android/Storage.java');
  assert.equal(g.contractCandidates.find(c => c.family === 'sql-relation').certainty, 'inferred');
  assert.equal(g.contractCandidates.find(c => c.family === 'api-operation').certainty, 'unknown');
});
