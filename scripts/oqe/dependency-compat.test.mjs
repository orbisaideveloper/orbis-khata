import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {parse,serialize} from 'parse5'
const require=createRequire(import.meta.url)
test('patched plist remains compatible with actual CommonJS Capacitor and simple-plist consumers',()=>{
  const lock=JSON.parse(readFileSync(new URL('../../package-lock.json',import.meta.url),'utf8'))
  assert.equal(lock.packages['node_modules/plist'].version,'5.0.1')
  assert.equal(lock.packages['node_modules/parse5'].version,'8.1.1')
  const plist=require('plist'), {__importDefault}=require('tslib'), simple=require('simple-plist')
  const value={bundle:'Synthetic fixture',nested:{enabled:true},count:42}
  // Capacitor cordova and simple-plist use tslib/CommonJS default import adaptation;
  // native-run and Capacitor SPM access the named parse/build methods.
  assert.deepEqual(__importDefault(plist).default.parse(plist.build(value)),value)
  assert.deepEqual(plist.parse(plist.build(value)),value)
  assert.deepEqual(simple.parse(simple.stringify(value)),value)
  const dir=mkdtempSync(join(tmpdir(),'khata-plist-fixture-'))
  try{const path=join(dir,'Info.plist');simple.writeFileSync(path,value);assert.deepEqual(simple.readFileSync(path),value)}
  finally{rmSync(dir,{recursive:true,force:true})}
})
test('patched parse5 preserves Unicode text used by Bengali/Hindi UI fixtures',()=>{
  const body=serialize(parse('<main>বাংলা हिन्दी 😀</main>'))
  assert.ok(body.includes('<main>বাংলা हिन्दी 😀</main>'))
})
