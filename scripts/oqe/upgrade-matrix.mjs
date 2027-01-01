// Node 24. Run only reviewed historical blobs, never an arbitrary caller's ref.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {tmpdir} from 'node:os'
import {join,resolve,sep} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {vitestReceipt} from './runner-evidence.mjs'

export const cp28='2a8da3d42221c56477e64fc6d10ece79b28ca11c'
export const play28='2fdb662f26a8b35d4929df63e5ac52ffb2015473'
const play28Tree='53ecaea7476ab92a042ca0febe5d2cd447282c14'
export const play32='3706ce849d6266d9ea8fd40ebe7b703cc5d710bb'
const representatives=[
  'f779254de4cdc022171bf51257a59048aab39fb5',
  '10738887d91ef77fe1b75c7f1185dea27e114947',
  'e718dea834465aa0ab7c26db0544c7fe531e21bc',
  '970d1d6040a6311520bf4fc9f9392f84afb5564f',
  'b1f37cd0697b77ae595033a76b0922b7cccc289e',
]
const core=['src/local-db/sqlite-schema.ts','src/local-db/sqlite-repository.ts','src/sync/financial-backup.ts']
const inventory=[...core,'src/daily-ledger/repository.ts','src/daily-ledger/native-category-master.ts',
  'src/daily-ledger/backup.ts','src/native-local/runtime.ts','src/native-local/snapshot-policy.ts',
  'src/demo/store.ts','src/offline-integration/native-transactional-sync-store.ts',
  'android/app/src/main/java/com/orbisaideveloper/khata/OrbisKhataKeyBridge.java']
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
// CP30 Sonar refactors were independently reviewed against the exact CP28
// blobs. Never authorize another version by path. Both transitions require
// native provider/ownership/rollback tests AND all existing populated journeys.
const reviewedNativeBlobs=Object.freeze({
  'src/local-db/android-sqlcipher-runtime.ts':Object.freeze(['9fcd1d9b5f9582d01c661225e727eeefd6e429b5','4780adfcb4babd6f6f7e5e60a41c94cf594306a6']),
  'src/native-local/runtime.ts':Object.freeze(['c15f0725f88f0e5785a93d17416ad412a5de947f','7b32c4a455f03431750e17a4ffdf31bf526b4eb6']),
})
const nativeReviewTests=Object.freeze(['src/local-db/android-sqlcipher-connection.test.ts','src/local-db/android-sqlcipher-runtime.test.ts','src/local-db/native-cipher-gate.test.ts','src/native-local/runtime.test.ts','src/native-local/seller-posted-customer-statement.test.ts','tests/daily-ledger/oqe-native-fixture.test.ts'])
// CP32 is a new encrypted working-copy record, not a path-wide refactor exemption.
// Preserve the historical CP30 pair; the new exact CP28-to-CP32 transition must
// also execute real file-backed SQLite + software AES receipt lifecycle evidence.
const receiptWorkingTransition=Object.freeze({path:'src/native-local/runtime.ts',before:'c15f0725f88f0e5785a93d17416ad412a5de947f',after:'ba39b71c43d4b64efd6dd82c1c9440c40be07247'})
const receiptWorkingTests=Object.freeze(['tests/lottery/host-native-receipt-working.test.ts','src/lottery/receipt-working.test.ts','src/lottery/native-receipt-ui.test.tsx','src/lottery/native-receipt-hook.test.tsx','src/lottery/native-receipt-transport.test.ts','src/lottery/legacy-phone-save.test.tsx'])
const receiptWorkingScope='HOST_SQLITE_SOFTWARE_AES_REAL_NATIVE_RUNTIME'
// CP35 combines reviewed encrypted chunk reuse and the native-only atomic day
// command. Preserve all previous gates; this exact transition adds day replay,
// rollback, host AES receipt and unchanged-chunk tests, never a path exemption.
const dayCorrectionTransition=Object.freeze({path:'src/native-local/runtime.ts',before:'c15f0725f88f0e5785a93d17416ad412a5de947f',after:'04a7dc0cc904f55e18bfa31238f969fe57761dde'})
const dayCorrectionTests=Object.freeze(['tests/lottery/day-native.test.ts','src/lottery/day-correction.test.ts'])
const dayCorrectionScope='HOST_SQLITE_SOFTWARE_AES_ATOMIC_OWNER_DAY_CORRECTION'
// Main promotion of only the ordinary staged v2 writer and borrowed snapshot.
// The two exact CP28-to-candidate blobs must appear together; no QA journal,
// fixture checkpoint or new persistence authority is accepted by this review.
const mainStagedBlobs=Object.freeze({
  'src/native-local/runtime.ts':Object.freeze(['c15f0725f88f0e5785a93d17416ad412a5de947f','c255bbae1c8be077f266839bb28f656716f8fc53']),
  'src/demo/store.ts':Object.freeze(['a58dd1be7f5691712e3c1d2642d26514e5534ad9','ea04ab7fb1c5a1c8aafe0fbc94386397fd1a9413']),
})
// Q456: the exact staged runtime recovery refactor retains the same v2
// store pair, mandatory provider/receipt/day tests and populated rollback.
const mainStagedRecoveryRefactor=Object.freeze({
  path:'src/native-local/runtime.ts',
  before:'c15f0725f88f0e5785a93d17416ad412a5de947f',
  after:'6238d0c8cce6d52213f771876344ca743f509a5f',
})
const isMainStaged=({path,before,after})=>
  (Object.hasOwn(mainStagedBlobs,path)&&mainStagedBlobs[path][0]===before&&mainStagedBlobs[path][1]===after)||
  (path===mainStagedRecoveryRefactor.path&&before===mainStagedRecoveryRefactor.before&&after===mainStagedRecoveryRefactor.after)
const requiresMainStaging=reviewed=>reviewed.some(isMainStaged)
const mainStagedTests=Object.freeze(['tests/lottery/native-recurring-sqlite.test.ts','src/demo/store.test.ts','src/native-local/snapshot.test.ts','src/customer-view/relay/sync.test.ts'])
const mainStagedScope='HOST_V2_STAGED_SAVE_AND_ROLLBACK_ONLY'
function checkMainStagingGroup(reviewed) {
  if(requiresMainStaging(reviewed)) assert.ok(Object.keys(mainStagedBlobs).every(path=>reviewed.some(row=>row.path===path&&isMainStaged(row))),'Incomplete ordinary staged v2 blob group')
}
const requiresDayCorrection=reviewed=>requiresMainStaging(reviewed)||reviewed.some(row=>row.path===dayCorrectionTransition.path&&row.before===dayCorrectionTransition.before&&row.after===dayCorrectionTransition.after)
const requiresReceiptWorking=reviewed=>requiresDayCorrection(reviewed)||reviewed.some(row=>row.path===receiptWorkingTransition.path&&row.before===receiptWorkingTransition.before&&row.after===receiptWorkingTransition.after)
// CP37 Business lifecycle adds only append-only metadata commands; exact
// historical/current blobs require real file-backed encrypted legacy readback,
// candidate lifecycle/replay/restore, and existing native tests. No path exemption.
const reviewedBusinessBlobs=Object.freeze({
  'src/daily-ledger/AndroidDailyLedger.tsx':Object.freeze(['e316aa3f9bbec6c2ad5ad5d4137c8b5b16ff7173','cdb3f23058e64e9ff568376252b30bcac7f76dba']),
  'src/daily-ledger/AndroidLedgerLocalBackup.test.tsx':Object.freeze(['805ff029dfba29462671c185f1d0f261ac00ee7a','20e04c91b398e8eaa15f3f9b97397dd5237aba0a']),
  'src/daily-ledger/BusinessEntryForm.test.tsx':Object.freeze(['9f083cb2478718b56051077786e8c162cee7d4af','302baad19533473e616691e021321fcc3fc71dd4']),
  'src/daily-ledger/BusinessEntryForm.tsx':Object.freeze(['a93e1c7f77d760da67abd88f0ad3e93cff933359','6bfdb568a25c63d2873adb5657a58d8db4a0ef8a']),
  'src/daily-ledger/DailyLedger.tsx':Object.freeze(['29cf799ad1525ff0769efd792580e8f6bba7c415','a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a']),
  'src/daily-ledger/WebDailyLedger.tsx':Object.freeze(['2352cb928415c237bdfef86fd15e07527cb3008a','22fa9588756537984489dda1a489c9ce81efb69f']),
  'src/daily-ledger/business-accounts.ts':Object.freeze(['99db040f8734a5a683b8ac50e2d0bfc64e4b7ce5','4f1a9407136e401978ddff30589436a99eabd56e']),
  'src/daily-ledger/business-copy.ts':Object.freeze(['c5ffead34e121f6eff0772d83b7676115279ffe6','f46edb52079d31d3078711bbc0595321c17a9c8d']),
  'src/daily-ledger/copy.ts':Object.freeze(['572cb092467aef1c55a620c84545fab49bf0eb9f','6397759b7415ee7d1b91adac7abcdcdbf9896d8f']),
  'src/daily-ledger/journal.ts':Object.freeze(['213bc23aab49be48aab7b1cc9c8f7964cb6ffb4a','ca1ee739b8f34bc21bc5091e194723631f1067d6']),
  'src/daily-ledger/ledger-store.ts':Object.freeze(['6a6c59da9f9f8024dc707613d0dba2894f3a29e1','5767402d038130a2ab0e3e6822f66b074f7daec4']),
  'src/daily-ledger/server-service.ts':Object.freeze(['a1195fa88d4c626e31b0b0ccad3bf7b072e89868','735f04bb66339c6e82ae125b0623f3197dd9190b']),
  'src/daily-ledger/web-contract.ts':Object.freeze(['80328e7f6412e885c48501842891f55e9038d514','01b15139f8a85311cf06d625b65364e42f88381a']),
  'src/daily-ledger/web-store.test.tsx':Object.freeze(['7dfbb8832cfd96329d4eb92a3f5ac02734792583','807d569039df849f096e26ef05e09dead5a48744']),
  'src/daily-ledger/web-store.ts':Object.freeze(['c85198d0454e3d7e78d72f6ea0e291b43cd75629','5c371af3f70f68449308def6fb03da6599007873']),
})
const businessLifecycleTests=Object.freeze(['src/daily-ledger/business-accounts.test.ts','src/daily-ledger/BusinessEntryForm.test.tsx','src/daily-ledger/AndroidLedgerLocalBackup.test.tsx','src/daily-ledger/web-store.test.tsx','tests/daily-ledger/repository.test.ts'])
const businessLifecycleScope='HOST_DAILY_LEDGER_BUSINESS_LIFECYCLE_LEGACY_READBACK'
const matchesBusiness=(path,before,after)=>{
  const pair=Object.hasOwn(reviewedBusinessBlobs,path)?reviewedBusinessBlobs[path]:undefined
  return Boolean(pair&&pair[0]===before&&pair[1]===after)
}
const requiresBusinessLifecycle=reviewed=>reviewed.some(({path,before,after})=>matchesBusiness(path,before,after))
// Q455: the conservative demo review protects this exact TSX fixture too.
// Only the reviewed calendar-test pair is accepted, with real executable
// fixture evidence in addition to every existing native/rollback requirement.
const calendarFixtureTransition=Object.freeze({
  path:'src/demo/DemoWorkspace.acceptance.test.tsx',
  before:'f530574da3fb12c932279f638f44a2dcfcfee98d',
  after:'edb5ee1ed3d6d33fd0bc5842dafd5a172288e4cd',
})
const calendarFixtureTests=Object.freeze(['src/demo/DemoWorkspace.acceptance.test.tsx','src/demo/LiveWorkspace.test.tsx','src/accounting/date-range.test.ts'])
const calendarFixtureScope='HOST_CALENDAR_FIXTURE_EXACT_REPORT_TRANSITION'
const matchesCalendarFixture=({path,before,after})=>
  path===calendarFixtureTransition.path&&before===calendarFixtureTransition.before&&after===calendarFixtureTransition.after
const requiresCalendarFixture=reviewed=>reviewed.some(matchesCalendarFixture)
const reviewTestsFor=reviewed=>[
  ...nativeReviewTests,
  ...(requiresMainStaging(reviewed)?mainStagedTests:[]),
  ...(requiresReceiptWorking(reviewed)?receiptWorkingTests:[]),
  ...(requiresDayCorrection(reviewed)?dayCorrectionTests:[]),
  ...(requiresBusinessLifecycle(reviewed)?businessLifecycleTests:[]),
  ...(requiresCalendarFixture(reviewed)?calendarFixtureTests:[]),
]
export function reviewedPersistenceBlob(path, before, after) {
  const pair=Object.hasOwn(reviewedNativeBlobs,path)?reviewedNativeBlobs[path]:undefined
  return Boolean(pair&&pair[0]===before&&pair[1]===after)||
    requiresReceiptWorking([{path,before,after}])||matchesBusiness(path,before,after)||matchesCalendarFixture({path,before,after})
}
export function review(changed, blobs=()=>[]) {
  const risk=changed.filter(p=>!p.endsWith('.test.ts') && (
    inventory.includes(p)||/^src\/(local-db|offline-integration|native-local|sync|daily-ledger|demo)\//u.test(p)||
    /^(src|vendor|android\/app\/src\/main)\/.*(schema|persist|migrat|backup|sqlite|keystore|snapshot|storage|repository|keybridge|codec)/iu.test(p)))
  const reviewed=[],unreviewed=[]
  for(const path of risk){
    const [before,after]=blobs(path)
    if(reviewedPersistenceBlob(path,before,after)) reviewed.push({path,before,after})
    else unreviewed.push(path)
  }
  assert.deepEqual(unreviewed,[],'Persistence change requires reviewed fixture or evidence: '+unreviewed.join(', '))
  checkMainStagingGroup(reviewed)
  return reviewed.sort((a,b)=>a.path.localeCompare(b.path,'en'))
}
// Approved R8 launcher preference: exact old/new UI component blobs only.
// The existing owner-specific order array remains compatible with previous
// versions. A new owner-specific optional favorite is not financial storage.
// Still require the real legacy-order, owner isolation and rollback tests.
const workspacePreferenceTransition=Object.freeze({
  path:'src/WorkspaceCards.tsx', before:'7357841449177768027f4347c2507f3033c6fa74',
  after:'efad9381093dba8ace345943954e55b02e0f0fae',
})
const workspacePreferenceTests=Object.freeze(['src/WorkspaceCards.test.tsx'])
const workspacePreferenceScope='HOST_UI_OWNER_PREFERENCE_LEGACY_ROLLBACK'
const sourceBlob=text=>{
  const bytes=Buffer.from(text,'utf8')
  return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')
}
export function checkUiPreferenceReview(receipt,reviewed,root) {
  if(!reviewed.length){assert.equal(receipt??null,null);return}
  assert.deepEqual(receipt?.transitions,reviewed)
  assert.equal(receipt?.scope,workspacePreferenceScope)
  assert.equal(receipt?.physicalAndroid,'NOT_VERIFIED')
  assert.ok(vitestReceipt(receipt?.vitest,workspacePreferenceTests,root),'Missing/failed owner preference compatibility evidence')
}
export function checkPersistenceDeclarations(declarations, reviewed, source) {
  const changed=declarations.filter(p=>p&&!/\.test\.[jt]sx?$/u.test(p))
  const bootstrap='src/local-db/android-sqlcipher-runtime.ts'
  const literal="db.execute('CREATE TABLE IF NOT EXISTS step3_cipher_bootstrap (k INTEGER PRIMARY KEY)', false)"
  const patterns=/CREATE TABLE|ALTER TABLE|PRAGMA user_version|indexedDB[.]open|onupgradeneeded|financialBackupCodec[(]|localStorage[.]setItem|setVersion[(]/u
  const uiReviewed=[]
  const unreviewed=changed.filter(path=>{
    if(path===workspacePreferenceTransition.path) {
      const before=sourceBlob(source(cp28,path)),after=sourceBlob(source('HEAD',path))
      if(before===workspacePreferenceTransition.before&&after===workspacePreferenceTransition.after) {
        uiReviewed.push({path,before,after})
        return false
      }
      return true
    }
    if(path!==bootstrap||!reviewed.some(row=>row.path===path&&reviewedPersistenceBlob(path,row.before,row.after))) return true
    const declarationsOf=text=>text.split('\n').filter(line=>patterns.test(line))
    const before=declarationsOf(source(cp28,path)),after=declarationsOf(source('HEAD',path))
    // Only the catch on the unchanged exact bootstrap statement moved. No
    // new/missing declaration or modified SQL/call arguments may pass.
    return before.length!==1||after.length!==1||!before[0].includes(literal)||!after[0].includes(literal)
  })
  assert.deepEqual(unreviewed,[],'New or changed persistence declaration needs evidence')
  return uiReviewed
}
export function checkNativeReview(receipt, reviewed, root) {
  if(!reviewed.length){assert.equal(receipt,null);return}
  assert.deepEqual(receipt?.transitions,reviewed)
  assert.equal(receipt?.scope,'HOST_NATIVE_PROVIDER_CONTRACT_AND_MOCKED_OWNERSHIP')
  assert.equal(receipt?.physicalAndroid,'NOT_VERIFIED')
  assert.equal(receipt?.providerContract,'PASS')
  checkMainStagingGroup(reviewed)
  if(requiresMainStaging(reviewed))assert.equal(receipt?.mainStagedScope,mainStagedScope,'Missing ordinary staged v2 scope')
  if(requiresReceiptWorking(reviewed))assert.equal(receipt?.receiptWorkingScope,receiptWorkingScope,'Missing real file-backed receipt working scope')
  if(requiresDayCorrection(reviewed))assert.equal(receipt?.dayCorrectionScope,dayCorrectionScope,'Missing atomic day correction scope')
  if(requiresBusinessLifecycle(reviewed))assert.equal(receipt?.businessLifecycleScope,businessLifecycleScope,'Missing historical Business lifecycle evidence')
  if(requiresCalendarFixture(reviewed))assert.equal(receipt?.calendarFixtureScope,calendarFixtureScope,'Missing exact calendar fixture scope')
  assert.ok(vitestReceipt(receipt?.vitest,reviewTestsFor(reviewed),root),'Missing/failed native ownership evidence')
}
export function groupHistory(rows) {
  assert.equal(Object.keys(rows).length,505,'Incomplete CP28 ancestry')
  const groups=new Map()
  for(const [commit,blobs] of Object.entries(rows)){
    assert.equal(blobs.length,inventory.length)
    const key=blobs.slice(0,3).join(':')
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(commit)
  }
  const epochs=representatives.map((source,i)=>{
    const blobs=rows[source]?.slice(0,3)
    assert.ok(blobs?.[0] && blobs[1] && Boolean(blobs[2])===(i>=3),'Missing epoch evidence')
    const key=blobs.join(':'),commits=groups.get(key)
    assert.ok(commits?.includes(source),'Unmapped epoch')
    groups.delete(key)
    return {source,blobs,commits}
  })
  assert.deepEqual([...groups.keys()],['::'])
  assert.equal(groups.get('::').length,125)
  return {epochs,unmapped:groups.get('::')}
}
export function mapPlay28(epochs){
  const adapter='b1f37cd0697b77ae595033a76b0922b7cccc289e'
  assert.deepEqual(epochs.filter(e=>e.commits.includes(play28)).map(e=>e.source),[adapter],
    'Play 28 adapter mismatch')
  return {versionCode:28,source:play28,tree:play28Tree,adapter}
}
export function history(){
  requireHistory(play28,'HEAD')
  assert.equal(git('rev-parse',cp28+'^{tree}'),'4106a97e1afdd3d28c1a93e7a83336b9236888a9')
  requireHistory(cp28,'HEAD')
  const tree=git('write-tree')
  const blobs=path=>{try{return [git('rev-parse',cp28+':'+path),git('rev-parse',tree+':'+path)]}catch{return []}}
  const reviewed=review(git('diff','--no-renames','--name-only',cp28,tree).split('\n'),blobs)
  const declarations=git('diff','--no-renames','--name-only','-G',
    'CREATE TABLE|ALTER TABLE|PRAGMA user_version|indexedDB[.]open|onupgradeneeded|financialBackupCodec[(]|localStorage[.]setItem|setVersion[(]',
    cp28,tree,'--','src','vendor','android/app/src/main').split('\n')
  const reviewedUiPreferenceTransitions=checkPersistenceDeclarations(declarations,reviewed,(ref,path)=>execFileSync('git',['show',(ref==='HEAD'?tree:ref)+':'+path],{encoding:'utf8'}))
  const commits=git('rev-list','--topo-order','--reverse',cp28).split('\n')
  const paths=commits.flatMap(c=>inventory.map(p=>c+':'+p))
  const output=execFileSync('git',['cat-file','--batch-check=%(objectname) %(objecttype)'],{
    input:paths.join('\n')+'\n',encoding:'utf8',maxBuffer:4*1024*1024}).trim().split('\n')
  assert.equal(output.length,paths.length)
  const rows={},byPath=Object.fromEntries(inventory.map(p=>[p,{}]))
  for(const [i,line] of output.entries()){
    const p=inventory[i%inventory.length],c=commits[Math.floor(i/inventory.length)]
    const blob=line===paths[i]+' missing'?null:line.split(' ')[0]
    if(blob!==null)assert.match(line,/^[a-f0-9]{40} blob$/u)
    ;(rows[c]??=[]).push(blob)
    ;(byPath[p][blob??'absent']??=[]).push(c)
  }
  const groups=groupHistory(rows)
  return {...groups,byPath,play28:mapPlay28(groups.epochs),reviewedNativeTransitions:reviewed,reviewedUiPreferenceTransitions}
}

async function load(source,dir,hasBackup){
  const files=core.slice(0,hasBackup?3:2)
  for(const file of files)writeFileSync(join(dir,file.split('/').pop()),execFileSync('git',['show',source+':'+file]))
  const url=name=>pathToFileURL(join(dir,name+'.ts')).href
  const hook=registerHooks({resolve(name,ctx,next){
    if(name==='./sqlite-schema'&&ctx.parentURL===url('sqlite-repository'))return {url:url('sqlite-schema'),shortCircuit:true}
    return next(name,ctx)
  }})
  try{
    const db=await import(url('sqlite-repository'))
    const backup=hasBackup?await import(url('financial-backup')):null
    return {db,backup}
  }finally{hook.deregister()}
}
async function exercise(file,adapter,command,first){
  const db=new DatabaseSync(file)
  try{
    const port={
      async run(sql,args=[]){return db.prepare(sql).run(...args)},
      async get(sql,args=[]){return db.prepare(sql).get(...args)},
      async all(sql,args=[]){return db.prepare(sql).all(...args)},
      async transaction(fn){
        db.exec('BEGIN')
        try{const value=await fn();db.exec('COMMIT');return value}
        catch(error){db.exec('ROLLBACK');throw error}
      },
    }
    await adapter.ensureLocalSchema(port)
    await adapter.ensureLocalSchema(port)
    const repo=adapter.createLocalSqliteRepository(port)
    const {actorId,companyId,createdAt,operationId,sealedRecord}=command
    if(first)await repo.registerScope(actorId,companyId,createdAt)
    assert.equal(await repo.appendEncryptedCommand(command),first?'created':'already-present')
    await assert.rejects(repo.appendEncryptedCommand({...command,payloadDigest:'b'.repeat(64)}),/CONFLICT/u)
    const rows=await repo.pending(actorId,companyId)
    assert.equal(rows.length,1)
    assert.equal(rows[0].operation_id,operationId)
    assert.deepEqual(rows[0].sealed_record,sealedRecord)
    assert.deepEqual(await repo.pending('other',companyId),[])
    assert.equal(db.prepare('PRAGMA user_version').get().user_version,1)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
  }finally{db.close()}
}
export async function adapters({epochs}){
  const results=[]
  for(const {source,blobs} of epochs){
    const dir=mkdtempSync(join(tmpdir(),'khata-epoch-'))
    try{
      const old=await load(source,dir,Boolean(blobs[2]))
      const current=await load('HEAD',mkdtempSync(join(dir,'current-')),true)
      const actorId='synthetic',companyId='book',operationId='01234567-89ab-7def-8123-456789abcdef'
      const key=current.backup.generateFinancialBackupKey()
      const snapshot={version:1,operationId,amountPaise:'265100'}
      // Opaque synthetic BLOB before archives existed. Codec-only probe thereafter.
      const sealedRecord=old.backup?await old.backup.encryptFinancialBackup(actorId,snapshot,key):new Uint8Array(32).fill(42)
      const command={actorId,companyId,operationId,sealedRecord,createdAt:'2026-12-19T00:00:00Z',commandType:'payment',payloadDigest:'a'.repeat(64)}
      const file=join(dir,'fixture.sqlite')
      await exercise(file,old.db,command,true)
      await exercise(file,current.db,command,false)
      await exercise(file,old.db,command,false)
      if(old.backup){
        assert.deepEqual(await current.backup.inspectFinancialBackup(sealedRecord,actorId,key),snapshot)
        const corrupt=sealedRecord.slice()
        corrupt[corrupt.length-1]^=1
        await assert.rejects(current.backup.inspectFinancialBackup(corrupt,actorId,key))
        await assert.rejects(current.backup.inspectFinancialBackup(sealedRecord,'other',key))
        assert.deepEqual(await old.backup.inspectFinancialBackup(await current.backup.encryptFinancialBackup(actorId,snapshot,key),actorId,key),snapshot)
      }
      results.push({source,sqlite:'PASS',archiveCodec:old.backup?'PASS':'ABSENT'})
    }finally{rmSync(dir,{recursive:true,force:true})}
  }
  assert.equal(results.length,representatives.length)
  return results
}

export function checkJourneys(journeys,candidate,tree){
  assert.deepEqual(journeys.map(row=>row.baseline),[play32,cp28,play28])
  for(const row of journeys){
    assert.equal(row.status,'PASS')
    assert.equal(row.candidate,candidate)
    assert.equal(row.tree,tree)
    assert.equal(row.baselineTree,git('rev-parse',row.baseline+'^{tree}'))
    assert.equal(row.scope,'HOST_SQLITE_SOFTWARE_AES_SOURCE_UPGRADE')
    assert.equal(row.isolatedSynthetic,true)
    assert.equal(row.rollbackSourceReadback,true)
    assert.equal(row.businessLegacyReadback,true)
    assert.equal(row.businessLifecycleIsolatedRestore,true)
    assert.equal(row.signedAndroid,'NOT_VERIFIED')
    assert.deepEqual(row.phases,['seed','verify','rollback'])
  }
}

const pending=['Play 15 source mapping','Daily Ledger journeys before Play 28','Android SQLCipher and Keystore','installed Play upgrade']
export function checkResults(results){
  assert.deepEqual(results,representatives.map((source,i)=>({source,sqlite:'PASS',archiveCodec:i<3?'ABSENT':'PASS'})))
}
export function verifyUpgrade(report,candidate,tree){
  const receipt=JSON.parse(readFileSync(report,'utf8'))
  assert.equal(receipt.candidate,candidate)
  assert.equal(receipt.tree,tree)
  assert.equal(receipt.anchor,cp28)
  assert.equal(receipt.status,'PASS')
  assert.equal(receipt.scope,'HOST_ONLY')
  assert.deepEqual(receipt.pending,pending)
  checkResults(receipt.results)
  checkJourneys(receipt.journeys,candidate,tree)
  const current=history()
  assert.deepEqual(receipt.mapping,current,'Incorrect history or missing coverage')
  checkNativeReview(receipt.nativeReview,current.reviewedNativeTransitions,git('rev-parse','--show-toplevel'))
  checkUiPreferenceReview(receipt.uiPreferenceReview,current.reviewedUiPreferenceTransitions,git('rev-parse','--show-toplevel'))
}
async function run(report){
  assert.ok(report,'Supply a fresh external receipt path')
  assert.ok(!existsSync(report),'Existing receipt refused')
  assert.ok(!resolve(report).startsWith(git('rev-parse','--show-toplevel')+sep),'External receipt required')
  assert.equal(git('status','--porcelain'),'','Clean committed candidate required')
  const candidate=git('rev-parse','HEAD'),tree=git('rev-parse','HEAD^{tree}')
  const mapping=history()
  let nativeReview=null
  if(mapping.reviewedNativeTransitions.length){
    const dir=mkdtempSync(join(tmpdir(),'oqe-native-review-'))
    try {
      const receipt=join(dir,'vitest.json')
      execFileSync(process.execPath,['--test','scripts/oqe/native-provider-contract.test.mjs'],{stdio:'inherit'})
      execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','run','--maxWorkers=1','--testTimeout=15000','--reporter=default','--reporter=json','--outputFile.json='+receipt,...reviewTestsFor(mapping.reviewedNativeTransitions)],{stdio:'inherit'})
      nativeReview={transitions:mapping.reviewedNativeTransitions,scope:'HOST_NATIVE_PROVIDER_CONTRACT_AND_MOCKED_OWNERSHIP',physicalAndroid:'NOT_VERIFIED',providerContract:'PASS',...(requiresMainStaging(mapping.reviewedNativeTransitions)?{mainStagedScope}:{}),...(requiresReceiptWorking(mapping.reviewedNativeTransitions)?{receiptWorkingScope}:{}),...(requiresDayCorrection(mapping.reviewedNativeTransitions)?{dayCorrectionScope}:{}),...(requiresBusinessLifecycle(mapping.reviewedNativeTransitions)?{businessLifecycleScope}:{}),...(requiresCalendarFixture(mapping.reviewedNativeTransitions)?{calendarFixtureScope}:{}),vitest:JSON.parse(readFileSync(receipt,'utf8'))}
      checkNativeReview(nativeReview,mapping.reviewedNativeTransitions,git('rev-parse','--show-toplevel'))
    }finally{rmSync(dir,{recursive:true,force:true})}
  }
  let uiPreferenceReview=null
  if(mapping.reviewedUiPreferenceTransitions.length){
    const dir=mkdtempSync(join(tmpdir(),'oqe-workspace-preference-'))
    try {
      const receipt=join(dir,'vitest.json')
      execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','run','--maxWorkers=1','--testTimeout=15000','--reporter=json','--outputFile.json='+receipt,...workspacePreferenceTests],{stdio:'inherit'})
      uiPreferenceReview={transitions:mapping.reviewedUiPreferenceTransitions,scope:workspacePreferenceScope,physicalAndroid:'NOT_VERIFIED',vitest:JSON.parse(readFileSync(receipt,'utf8'))}
      checkUiPreferenceReview(uiPreferenceReview,mapping.reviewedUiPreferenceTransitions,git('rev-parse','--show-toplevel'))
    }finally{rmSync(dir,{recursive:true,force:true})}
  }
  const results=await adapters(mapping)
  const journeys=[]
  for(const baseline of [play32,cp28,play28]){
    const output=execFileSync(process.execPath,['scripts/oqe/host-populated-upgrade.mjs',baseline],
      {encoding:'utf8',stdio:['ignore','pipe','inherit']})
    process.stdout.write(output)
    journeys.push(JSON.parse(output.trim().split('\n').at(-1)))
  }
  checkJourneys(journeys,candidate,tree)
  assert.equal(git('status','--porcelain'),'')
  assert.equal(git('rev-parse','HEAD'),candidate)
  const summary={candidate,tree,anchor:cp28,status:'PASS',scope:'HOST_ONLY',results,journeys,
    pending}
  writeFileSync(report,JSON.stringify({...summary,mapping,nativeReview,uiPreferenceReview},null,2)+'\n',{mode:0o600,flag:'wx'})
  verifyUpgrade(report,candidate,tree)
  console.log(JSON.stringify(summary))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run(process.argv[2])

// CP28 is a historical fixture, never a second parent of ordinary Main.
export function requireHistory(base,candidate,runGit=git){
  assert.ok([play32,cp28,play28].includes(base),'Unreviewed historical source')
  assert.equal(runGit('rev-parse',base+'^{tree}'),base===play28?play28Tree:base===cp28
    ?'4106a97e1afdd3d28c1a93e7a83336b9236888a9':'f458855afdc3b1dd8d0239cab1c8a3810790d0e7')
  runGit('merge-base','--is-ancestor',play28,play32)
  runGit('merge-base','--is-ancestor',play32,candidate)
  runGit('merge-base','--is-ancestor','c47229e2e455bb1fa8c4df25e2ae139848e4885e',candidate)
}
