import {test} from 'node:test'
import assert from 'node:assert/strict'
import {validateRegistry} from './regression-registry.mjs'
const a='src/a.test.ts',b='src/b.test.ts',ok=()=>true
test('cumulative regression catalogue fails missing historical, changed, duplicate and missing executable test paths',()=>{
 assert.deepEqual(validateRegistry({schema:1,tests:[a,b]},[a],[b],ok),[a,b])
 assert.throws(()=>validateRegistry({schema:1,tests:[b]},[a],[],ok),/MISSING_REQUIRED/)
 assert.throws(()=>validateRegistry({schema:1,tests:[a]},[],[b],ok),/MISSING_REQUIRED/)
 assert.throws(()=>validateRegistry({schema:1,tests:[a,a]},[],[],ok),/INVALID/)
 assert.throws(()=>validateRegistry({schema:1,tests:[a]},[],[],()=>false),/INVALID/)
})
