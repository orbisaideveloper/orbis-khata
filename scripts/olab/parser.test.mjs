import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectSource} from './parser.mjs';

test('compiler AST keeps TSX commands, imports, exports and handlers without inventing comment/string calls',()=>{
  const result=inspectSource('src/View.tsx', [
    "import { type Model } from './model';",
    "import Panel from './Panel';",
    "export { helper } from './actions';",
    '// ghost();',
    'const note = "fakeCall()";',
    "export function View(){ const handler = () => requestKhata('party-sharing',{}); return <Panel onClick={handler}/>; }",
    'void import(dynamicSpecifier)',
    "void import('./lazy')",
    "void import('https://example.test/private?token=secret')",
    "registerPlugin('OrbisKhataOfflineBridge');",
  ].join('\n'));
  assert.equal(result.level,'compiler-ast');
  assert.deepEqual(result.imports.map(r=>[r.specifier,r.kind,r.line]),[
    ['./model','type',1],['./Panel','import',2],['./actions','reexport',3],['./lazy','dynamic-literal',8],
  ]);
  assert.ok(result.references.some(r=>r.kind==='jsx'&&r.name==='Panel'));
  assert.ok(result.references.some(r=>r.kind==='jsx-handler'&&r.name==='handler'));
  assert.ok(result.references.some(r=>r.kind==='api-operation-candidate'&&r.name==='party-sharing'));
  assert.ok(result.references.some(r=>r.kind==='native-bridge-call-candidate'&&r.name==='OrbisKhataOfflineBridge'));
  assert.ok(result.symbols.some(r=>r.id==='function:View.handler'));
  assert.ok(result.unknowns.includes('NON_LITERAL_OR_UNSAFE_MODULE_SPECIFIER'));
  const serialized=JSON.stringify(result);
  assert.doesNotMatch(serialized,/fakeCall|ghost|secret|https:/u);
});

test('path-independent IDs retain name on a move; single-line edit changes hash; overloads are distinct',()=>{
  const start='function one(x: string): string;\nfunction one(x: number): number;\nfunction one(x: any){return x;}';
  const old=inspectSource('src/one.ts',start);
  const newFacts=inspectSource('src/moved.ts','\n'+start.replace('return x;', 'return x+1;'));
  assert.deepEqual(old.symbols.map(s=>s.id),['function:one','function:one#2','function:one#3']);
  assert.deepEqual(newFacts.symbols.map(s=>s.id),old.symbols.map(s=>s.id));
  assert.notEqual(old.symbols[2].hash,newFacts.symbols[2].hash);
  assert.equal(old.symbols[1].hash,newFacts.symbols[1].hash);
  assert.deepEqual(old.symbols.map(s=>s.start),[1,2,3]);
  assert.deepEqual(newFacts.symbols.map(s=>s.start),[2,3,4]);
  assert.ok(old.unknowns.includes('DUPLICATE_NAME_ORDINAL_IDENTITY'));
});

test('SQL token index distinguishes DDL, reads and writes, excluding quoted opaque bodies and comments',()=>{
  const result=inspectSource('supabase/migrations/a.sql', [
    '-- CREATE TABLE fake();',
    'CREATE TABLE IF NOT EXISTS ledger.entry(id bigint);',
    'CREATE OR REPLACE FUNCTION ledger.post() RETURNS void AS $body$',
    "  CREATE TABLE fake2(id bigint); strange quote '",
    '$body$ LANGUAGE sql;',
    'INSERT INTO ledger.entry VALUES (1);',
    'SELECT * FROM ledger.entry JOIN "ledger"."accounts" ON true;',
  ].join('\n'));
  assert.equal(result.level,'partial-token-index');
  assert.deepEqual(result.symbols.map(r=>[r.name,r.kind,r.start,r.end]),[
    ['ledger.entry','create-table',2,2],['ledger.post','create-function',3,5],
  ]);
  assert.deepEqual(result.references.map(r=>[r.name,r.kind]),[
    ['ledger.entry','sql-write-candidate'],['ledger.entry','sql-read-candidate'],['ledger.accounts','sql-read-candidate'],
  ]);
  assert.ok(result.unknowns.some(k=>k.includes('DOLLAR_BODY')));
});

test('JVM, Python and shell partial indexes identify repository declaration shapes and mark limits',()=>{
  const java=inspectSource('Bridge.java', `package com.orbis; import java.util.List;
@CapacitorPlugin(name="Offline")
public class Bridge { public void open() { } }`);
  assert.deepEqual(java.symbols.map(r=>r.name),['Bridge','Bridge.open']);
  assert.ok(java.references.some(r=>r.name==='Offline'&&r.kind==='native-bridge-decl-candidate'));
  const before='class Bridge {\n fun open(a: String): Boolean {\n return true\n }\n}';
  const kt=inspectSource('Bridge.kt',before);
  assert.equal(kt.symbols.find(r=>r.name==='Bridge.open')?.end,4);
  assert.notEqual(kt.symbols[1].hash,inspectSource('Bridge.kt',before.replace('true','false')).symbols[1].hash);
  const python=inspectSource('check.py','from .store import item\n# def fake(): pass\nclass Ledger:\n  def export(self):\n    return item()\n\ndef plain(): pass');
  assert.deepEqual(python.symbols.map(r=>r.name),['Ledger','Ledger.export','plain']);
  assert.equal(python.imports[0].specifier,'.store');
  const shell=inspectSource('run.sh','source "./helper.sh"\nrun_it() {\n echo "not_a_call()"\n}\n');
  assert.deepEqual(shell.symbols.map(r=>r.name),['run_it']);
  assert.equal(shell.imports[0].specifier,'./helper.sh');
  assert.deepEqual(inspectSource('run.sh','cat <<EOF\nfake() { return 0; }\nEOF').symbols,[]);
});

test('YAML, JSONC and path-only artifacts avoid exposing scalar values',()=>{
  const workflow=inspectSource('.github/workflows/one.yaml', [
    'jobs:','  verification:','    steps:','      - uses: actions/checkout@v6','      - run: print-hidden-value',
  ].join('\n'));
  assert.equal(workflow.level,'grammar-ast');
  assert.ok(workflow.symbols.some(r=>r.name==='jobs.verification.steps[1].run'&&r.start===5));
  assert.equal(workflow.imports[0].specifier,'actions/checkout@v6');
  assert.doesNotMatch(JSON.stringify(workflow),/print-hidden-value/u);
  const json=inspectSource('tsconfig.jsonc','{ // note\n "options":{"example":"sensitive-value"}}');
  assert.ok(json.symbols.some(r=>r.name==='options.example'));
  assert.doesNotMatch(JSON.stringify(json),/sensitive-value/u);
  assert.deepEqual(inspectSource('package-lock.json','{"packages":{}}').symbols,[]);
  assert.equal(inspectSource('release.apk',null).level,'path-only');
  assert.equal(inspectSource('index.css','a{}').level,'path-only');
});

test('Android XML indexes declaration names with actual element line spans without arbitrary attribute values',()=>{
 const a=inspectSource('android/app/AndroidManifest.xml', [
   '<manifest xmlns:android="urn:example">',' <application>','  <activity','   android:name=".MainActivity" android:label="private-label" />',' </application>',' <uses-permission android:name="android.permission.CAMERA" />','</manifest>',
 ].join('\n'));
 assert.equal(a.level,'grammar-events');
 assert.deepEqual(a.references.map(r=>[r.name,r.kind,r.line]),[
   ['.MainActivity','android-activity-declaration',3],['android.permission.CAMERA','android-uses-permission-declaration',6],
 ]);
 const activity=a.symbols.find(r=>r.name.endsWith('MainActivity'));
 assert.deepEqual([activity.start,activity.end],[3,4]);
 assert.doesNotMatch(JSON.stringify(a),/private-label|urn:example/u);
 assert.equal(inspectSource('dtd.xml','<!DOCTYPE a><a/>').level,'path-only');
 assert.equal(inspectSource('broken.xml','<a></b>').level,'path-only');
});
