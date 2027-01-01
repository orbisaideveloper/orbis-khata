import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {checkResults,verifyUpgrade,checkJourneys,cp28,play32,play28,mapPlay28,review,groupHistory,reviewedPersistenceBlob,checkPersistenceDeclarations,checkNativeReview,checkUiPreferenceReview} from './upgrade-matrix.mjs'
const tree=sha=>execFileSync('git',['rev-parse',sha+'^{tree}'],{encoding:'utf8'}).trim()
test('schema, codec, journal, identity and new storage paths demand evidence',()=>{
  for(const path of ['src/local-db/sqlite-schema.ts','src/native-local/runtime.ts','src/sync/financial-backup.ts',
    'src/demo/store.ts','src/daily-ledger/repository.ts','src/lottery/new-storage.ts',
    'android/app/src/main/java/com/orbisaideveloper/khata/OrbisKhataKeyBridge.java']){
    assert.throws(()=>review([path]),/Persistence change/)
  }
  review(['docs/PROJECT_STATUS.md','tests/lottery/host-populated-upgrade.test.ts'])
})
test('missing history cannot count as a tested legacy format',()=>{
  assert.throws(()=>groupHistory({}),/Incomplete/)
  const missing=Object.fromEntries(Array.from({length:505},(_,i)=>[String(i),Array(11).fill(null)]))
  assert.throws(()=>groupHistory(missing),/Missing epoch/)
})
test('missing rollback, duplicate baseline, stale tree and inflated hardware claims fail closed',()=>{
  const rows=[play32,cp28,play28].map(baseline=>({baseline,baselineTree:tree(baseline),candidate:cp28,tree:tree(cp28),
    scope:'HOST_SQLITE_SOFTWARE_AES_SOURCE_UPGRADE',status:'PASS',phases:['seed','verify','rollback'],
    rollbackSourceReadback:true,businessLegacyReadback:true,businessLifecycleIsolatedRestore:true,signedAndroid:'NOT_VERIFIED',isolatedSynthetic:true}))
  const check=data=>checkJourneys(data,cp28,rows[0].tree)
  check(rows)
  for(const delta of [{phases:['seed','verify']},{tree:'stale'},{status:'SKIP'},{signedAndroid:'PASS'},
    {rollbackSourceReadback:false},{businessLegacyReadback:false},{businessLifecycleIsolatedRestore:false},{baselineTree:''},{candidate:'wrong'},{isolatedSynthetic:false}]){
    for(const target of rows)assert.throws(()=>check(rows.map(row=>row===target?{...row,...delta}:row)))
  }
  assert.throws(()=>check([]))
  assert.throws(()=>check(rows.slice(0,2)))
  assert.throws(()=>check([rows[0],rows[1],rows[0]]))
})
test('Play 28 needs one exact adapter and the published source tree',()=>{
  const epoch={source:'b1f37cd0697b77ae595033a76b0922b7cccc289e',commits:[play28]}
  assert.equal(mapPlay28([epoch]).tree,tree(play28))
  for(const epochs of [[],[epoch,epoch],[{...epoch,source:play32}],[{...epoch,commits:[cp28]}]]){
    assert.throws(()=>mapPlay28(epochs),/adapter mismatch/)
  }
})
test('same executable is required by local, Quality and ordinary Android before build',()=>{
  const command='scripts/oqe/upgrade-matrix.mjs'
  for(const [path,before] of [['scripts/oqe/run-local.mjs',"'feature-map'"],
    ['.github/workflows/quality.yml','npm run lint'],['.github/workflows/android.yml','python3 scripts/khata.py test android']]){
    const text=readFileSync(path,'utf8')
    assert.ok(text.includes(command)&&text.indexOf(command)<text.indexOf(before))
    if(path.endsWith('.yml'))assert.match(text,/fetch-depth: 0/)
  }
  assert.ok(JSON.parse(readFileSync('scripts/oqe/critical-regression.json')).tests.includes('tests/lottery/host-populated-upgrade.test.ts'))
})

test('Quality preserves a clean worktree through Python preflight before migration gate',()=>{
  const workflow=readFileSync('.github/workflows/quality.yml','utf8')
  assert.match(workflow,/^ {4}env:\n {6}PYTHONDONTWRITEBYTECODE: [\"']?1[\"']?$/m)
  assert.ok(workflow.indexOf('python3 -m unittest discover')<workflow.indexOf('node scripts/oqe/upgrade-matrix.mjs'))
  assert.match(readFileSync('scripts/oqe/upgrade-matrix.mjs','utf8'),/Clean committed candidate required/)
})

test('absent receipt and incomplete adapter execution fail even with a successful process exit',()=>{
  assert.throws(()=>verifyUpgrade('missing-host-'+process.pid+'.json',cp28,tree(cp28)),/ENOENT/)
  assert.throws(()=>checkResults([]))
  assert.throws(()=>checkResults(Array(5).fill({source:cp28,sqlite:'PASS',archiveCodec:'PASS'})))
})

test('Main accepts only pinned histories and rejects missing, substituted and unrelated sources',async()=>{
  const {requireHistory}=await import('./upgrade-matrix.mjs')
  for(const base of [play32,cp28,play28]){
    requireHistory(base,'HEAD')
    assert.throws(()=>requireHistory(base,cp28))
    assert.throws(()=>requireHistory(base,'HEAD',()=>{throw Error('missing history')}),/missing history/)
    assert.throws(()=>requireHistory(base,'HEAD',()=> '0'.repeat(40)),/strictly equal/)
  }
  assert.throws(()=>requireHistory('0'.repeat(40),'HEAD'),/Unreviewed/)
})

test('reviewed native refactor is bound to exact before and after blobs, not a path exception',()=>{
  const path='src/local-db/android-sqlcipher-runtime.ts'
  const before='9fcd1d9b5f9582d01c661225e727eeefd6e429b5',after='4780adfcb4babd6f6f7e5e60a41c94cf594306a6'
  assert.ok(reviewedPersistenceBlob(path,before,after))
  assert.deepEqual(review([path],()=>[before,after]),[{path,before,after}])
  for(const value of [[before,'0'.repeat(40)],['0'.repeat(40),after],[after,before],[]]){
    assert.throws(()=>review([path],()=>value),/Persistence change/)
  }
  assert.throws(()=>review(['src/local-db/sqlite-schema.ts'],()=>[before,after]),/Persistence change/)
  const rows=[{path,before,after}]
  const statement="db.execute('CREATE TABLE IF NOT EXISTS step3_cipher_bootstrap (k INTEGER PRIMARY KEY)', false)"
  checkPersistenceDeclarations([path],rows,()=>statement)
  for(const changed of ['CREATE TABLE wrong(k INT)',statement+'\nALTER TABLE wrong ADD bad INT',statement.replace('false','true')]){
    assert.throws(()=>checkPersistenceDeclarations([path],rows,ref=>ref===cp28?statement:changed),/Persistence declaration|persistence declaration/)
  }
  assert.throws(()=>checkPersistenceDeclarations([path],[],()=>statement),/persistence declaration/)
  assert.throws(()=>checkNativeReview(null,rows,process.cwd()),/transitions|deep|undefined/)
  assert.throws(()=>checkNativeReview({transitions:rows,scope:'HOST_NATIVE_PROVIDER_CONTRACT_AND_MOCKED_OWNERSHIP',physicalAndroid:'NOT_VERIFIED',providerContract:'PASS',vitest:{success:true,testResults:[]}},rows,process.cwd()),/Missing\/failed native ownership evidence/)
  assert.throws(()=>checkNativeReview({transitions:rows,scope:'HOST_NATIVE_PROVIDER_CONTRACT_AND_MOCKED_OWNERSHIP',physicalAndroid:'PASS'},rows,process.cwd()),/strictly equal/)
})

test('CP32 receipt persistence requires the exact new reviewed runtime blob and real host receipt evidence',()=>{
 const path='src/native-local/runtime.ts',before='c15f0725f88f0e5785a93d17416ad412a5de947f',after='ba39b71c43d4b64efd6dd82c1c9440c40be07247'
 const rows=[{path,before,after}]
 assert.deepEqual(review([path],()=>[before,after]),rows)
 assert.ok(reviewedPersistenceBlob(path,before,'7b32c4a455f03431750e17a4ffdf31bf526b4eb6'))
 assert.throws(()=>review([path],()=>[before,'0'.repeat(40)]),/Persistence change/)
 assert.throws(()=>review([path],()=>['7b32c4a455f03431750e17a4ffdf31bf526b4eb6',after]),/Persistence change/)
 const receipt={transitions:rows,scope:'HOST_NATIVE_PROVIDER_CONTRACT_AND_MOCKED_OWNERSHIP',physicalAndroid:'NOT_VERIFIED',providerContract:'PASS',vitest:{success:true,testResults:[]}}
 assert.throws(()=>checkNativeReview(receipt,rows,process.cwd()),/receipt working scope/)
 assert.throws(()=>checkNativeReview({...receipt,receiptWorkingScope:'HOST_SQLITE_SOFTWARE_AES_REAL_NATIVE_RUNTIME'},rows,process.cwd()),/Missing\/failed native ownership evidence/)
 assert.ok(JSON.parse(readFileSync('scripts/oqe/critical-regression.json')).tests.includes('tests/lottery/host-native-receipt-working.test.ts'))
})

test('CP35 exact native transition requires receipt AND day-correction evidence, rejects an arbitrary blob',()=>{
 const path='src/native-local/runtime.ts',before='c15f0725f88f0e5785a93d17416ad412a5de947f',after='04a7dc0cc904f55e18bfa31238f969fe57761dde'
 const rows=[{path,before,after}]
 assert.deepEqual(review([path],()=>[before,after]),rows)
 assert.ok(reviewedPersistenceBlob(path,before,'ba39b71c43d4b64efd6dd82c1c9440c40be07247'))
 assert.throws(()=>review([path],()=>[before,'0'.repeat(40)]),/Persistence change/)
 const receipt={transitions:rows,scope:'HOST_NATIVE_PROVIDER_CONTRACT_AND_MOCKED_OWNERSHIP',physicalAndroid:'NOT_VERIFIED',providerContract:'PASS',vitest:{success:true,testResults:[]}}
 assert.throws(()=>checkNativeReview(receipt,rows,process.cwd()),/receipt working scope/)
 const working={...receipt,receiptWorkingScope:'HOST_SQLITE_SOFTWARE_AES_REAL_NATIVE_RUNTIME'}
 assert.throws(()=>checkNativeReview(working,rows,process.cwd()),/atomic day correction scope/)
 assert.throws(()=>checkNativeReview({...working,dayCorrectionScope:'HOST_SQLITE_SOFTWARE_AES_ATOMIC_OWNER_DAY_CORRECTION'},rows,process.cwd()),/Missing\/failed native ownership evidence/)
})

test('Business persistence transition is exact-blob only and needs dedicated receipt scope',()=>{
 const path='src/daily-ledger/journal.ts',before='213bc23aab49be48aab7b1cc9c8f7964cb6ffb4a',after='ca1ee739b8f34bc21bc5091e194723631f1067d6'
 const rows=[{path,before,after}]
 assert.deepEqual(review([path],()=>[before,after]),rows)
 assert.throws(()=>review([path],()=>[before,'0'.repeat(40)]),/Persistence change/)
 assert.throws(()=>review([path],()=>['0'.repeat(40),after]),/Persistence change/)
 assert.throws(()=>review(['src/daily-ledger/repository.ts'],()=>[before,after]),/Persistence change/)
 const receipt={transitions:rows,scope:'HOST_NATIVE_PROVIDER_CONTRACT_AND_MOCKED_OWNERSHIP',physicalAndroid:'NOT_VERIFIED',providerContract:'PASS',vitest:{success:true,testResults:[]}}
 assert.throws(()=>checkNativeReview(receipt,rows,process.cwd()),/Business lifecycle evidence/)
 assert.throws(()=>checkNativeReview({...receipt,businessLifecycleScope:'HOST_DAILY_LEDGER_BUSINESS_LIFECYCLE_LEGACY_READBACK'},rows,process.cwd()),/Missing\/failed native ownership evidence/)
})

test('R8 UI-only preference declaration requires exact legacy/current blobs and executable compatibility evidence',()=>{
 const path='src/WorkspaceCards.tsx'
 const old=execFileSync('git',['show',cp28+':'+path],{encoding:'utf8'})
 const now=readFileSync(path,'utf8')
 const rows=checkPersistenceDeclarations([path],[],ref=>ref===cp28?old:now)
 assert.deepEqual(rows,[{path,before:'7357841449177768027f4347c2507f3033c6fa74',after:'efad9381093dba8ace345943954e55b02e0f0fae'}])
 assert.throws(()=>checkPersistenceDeclarations([path],[],ref=>ref===cp28?old:now+'\nlocalStorage.setItem("other","bad")'),/persistence declaration/)
 assert.throws(()=>checkPersistenceDeclarations([path],[],ref=>ref===cp28?old+' ':now),/persistence declaration/)
 assert.throws(()=>checkPersistenceDeclarations(['src/other.tsx'],[],()=>now),/persistence declaration/)
 assert.throws(()=>checkUiPreferenceReview(null,rows,process.cwd()))
 assert.throws(()=>checkUiPreferenceReview({transitions:rows,scope:'HOST_UI_OWNER_PREFERENCE_LEGACY_ROLLBACK',physicalAndroid:'NOT_VERIFIED',vitest:{success:true,testResults:[]}},rows,process.cwd()),/Missing\/failed owner preference/)
 checkUiPreferenceReview(null,[],process.cwd())
 assert.ok(JSON.parse(readFileSync('scripts/oqe/critical-regression.json')).tests.includes('src/WorkspaceCards.test.tsx'))
})

test('staging pins all five blobs and requires additional host proof while retaining CP35 checks',()=>{
 const pairs={
  'src/native-local/runtime.ts':Object.freeze(['c15f0725f88f0e5785a93d17416ad412a5de947f','2eba8723a00ffc638259b9120dafaa0700c74493']),
  'src/demo/store.ts':Object.freeze(['a58dd1be7f5691712e3c1d2642d26514e5534ad9','ea04ab7fb1c5a1c8aafe0fbc94386397fd1a9413']),
  'src/native-local/lottery-shadow.ts':Object.freeze(['ABSENT','17544719ed3a7444cb8b81f1ad3721ecca3db1e7']),
  'src/native-local/lottery-journal.ts':Object.freeze(['ABSENT','de2b3ae07fb97c3cb491ce55d925a8ce345d138d']),
  'src/native-local/lottery-shadow-table.ts':Object.freeze(['ABSENT','b06bc3dd45f9a5a532a4e5b7ed64903b29b5a848']),
 }
 const keys=Object.keys(pairs)
 const rows=review(keys,path=>pairs[path])
 for(const path of keys){
   assert.throws(()=>review([path],()=>[pairs[path][0],'0'.repeat(40)]),/Persistence change/)
   assert.throws(()=>review([path],()=>['UNKNOWN',pairs[path][1]]),/Persistence change/)
 }
 const receipt={transitions:rows,scope:'HOST_NATIVE_PROVIDER_CONTRACT_AND_MOCKED_OWNERSHIP',physicalAndroid:'NOT_VERIFIED',providerContract:'PASS',
   receiptWorkingScope:'HOST_SQLITE_SOFTWARE_AES_REAL_NATIVE_RUNTIME',dayCorrectionScope:'HOST_SQLITE_SOFTWARE_AES_ATOMIC_OWNER_DAY_CORRECTION'}
 assert.throws(()=>checkNativeReview(receipt,rows,process.cwd()),/Missing staging evidence/)
 const proof={...receipt,stagedScope:'HOST_V2_STAGING_AND_ISOLATED_SHADOW'}
 assert.throws(()=>checkNativeReview({...proof,transitions:rows.slice(1)},rows.slice(1),process.cwd()),/Incomplete staging/)
 assert.throws(()=>checkNativeReview(proof,rows,process.cwd()),/Missing\/failed native ownership/)
})


test('V16 read-only QA runtime pins exact blob, preserves all staging transitions and requires additional executable evidence',()=>{
 const path='src/native-local/runtime.ts'
 const before='c15f0725f88f0e5785a93d17416ad412a5de947f'
 const after='76787baa13afe8996ad299f91353701eb4006a98'
 const pairs={
   [path]:[before,after],
   'src/demo/store.ts':['a58dd1be7f5691712e3c1d2642d26514e5534ad9','ea04ab7fb1c5a1c8aafe0fbc94386397fd1a9413'],
   'src/native-local/lottery-shadow.ts':['ABSENT','17544719ed3a7444cb8b81f1ad3721ecca3db1e7'],
   'src/native-local/lottery-journal.ts':['ABSENT','de2b3ae07fb97c3cb491ce55d925a8ce345d138d'],
   'src/native-local/lottery-shadow-table.ts':['ABSENT','b06bc3dd45f9a5a532a4e5b7ed64903b29b5a848']
 }
 const rows=review(Object.keys(pairs),name=>pairs[name])
 assert.equal(rows.length,5)
 assert.throws(()=>review([path],()=>[before,'0'.repeat(40)]),/Persistence change/)
 assert.throws(()=>review([path],()=>['UNKNOWN',after]),/Persistence change/)
 const receipt={transitions:rows,scope:'HOST_NATIVE_PROVIDER_CONTRACT_AND_MOCKED_OWNERSHIP',physicalAndroid:'NOT_VERIFIED',providerContract:'PASS',receiptWorkingScope:'HOST_SQLITE_SOFTWARE_AES_REAL_NATIVE_RUNTIME',dayCorrectionScope:'HOST_SQLITE_SOFTWARE_AES_ATOMIC_OWNER_DAY_CORRECTION',stagedScope:'HOST_V2_STAGING_AND_ISOLATED_SHADOW'}
 const incomplete=rows.filter(row=>row.path!== 'src/native-local/lottery-journal.ts')
 assert.throws(()=>checkNativeReview({...receipt,transitions:incomplete},incomplete,process.cwd()),/Incomplete staging/)
 assert.throws(()=>checkNativeReview(receipt,rows,process.cwd()),/Missing QA baseline read-only evidence/)
 assert.throws(()=>checkNativeReview({...receipt,qaBaselineScope:'HOST_QA_READ_ONLY_BASELINE_AND_DELTA_COMPARISON'},rows,process.cwd()),/Missing\/failed native ownership/)
})
