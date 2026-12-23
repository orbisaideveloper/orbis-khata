// Node 24. Run only reviewed historical blobs, never an arbitrary caller's ref.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {tmpdir} from 'node:os'
import {join,resolve,sep} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {pathToFileURL} from 'node:url'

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
export function review(changed) {
  const risk=changed.filter(p=>!p.endsWith('.test.ts') && (
    inventory.includes(p)||/^src\/(local-db|offline-integration|native-local|sync|daily-ledger|demo)\//u.test(p)||
    /^(src|vendor|android\/app\/src\/main)\/.*(schema|persist|migrat|backup|sqlite|keystore|snapshot|storage|repository|keybridge|codec)/iu.test(p)))
  assert.deepEqual(risk,[],'Persistence change requires reviewed fixture or evidence: '+risk.join(', '))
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
  review(git('diff','--no-renames','--name-only',cp28,tree).split('\n'))
  const declarations=git('diff','--no-renames','--name-only','-G',
    'CREATE TABLE|ALTER TABLE|PRAGMA user_version|indexedDB[.]open|onupgradeneeded|financialBackupCodec[(]|localStorage[.]setItem|setVersion[(]',
    cp28,tree,'--','src','vendor','android/app/src/main').split('\n')
  assert.deepEqual(declarations.filter(p=>p&&!/\.test\.[jt]sx?$/u.test(p)),[],'New or changed persistence declaration needs evidence')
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
  return {...groups,byPath,play28:mapPlay28(groups.epochs)}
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
  assert.deepEqual(receipt.mapping,history(),'Incorrect history or missing coverage')
}
async function run(report){
  assert.ok(report,'Supply a fresh external receipt path')
  assert.ok(!existsSync(report),'Existing receipt refused')
  assert.ok(!resolve(report).startsWith(git('rev-parse','--show-toplevel')+sep),'External receipt required')
  assert.equal(git('status','--porcelain'),'','Clean committed candidate required')
  const candidate=git('rev-parse','HEAD'),tree=git('rev-parse','HEAD^{tree}')
  const mapping=history()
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
  writeFileSync(report,JSON.stringify({...summary,mapping},null,2)+'\n',{mode:0o600,flag:'wx'})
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
