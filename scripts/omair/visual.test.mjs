import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { approvedPackage, comparePixels, fixtureVersion, inspectLayout, matchReference, pngSize, readApprovedPreview,
  readReference, sha256 } from './visual-contract.mjs'
import { approvedSnapshots, lockedGeometryRules, lockedRegistry, lockedPreview } from './visual-pins.mjs'

const header = (width=2,height=3) => {
  const data = Buffer.alloc(33)
  Buffer.from([137,80,78,71,13,10,26,10]).copy(data)
  data.writeUInt32BE(13,8)
  data.write('IHDR',12)
  data.writeUInt32BE(width,16)
  data.writeUInt32BE(height,20)
  return data
}

test('reference source and historical snapshots are pinned, never pixel golden by default', () => {
  for (const pin of [approvedPackage,lockedRegistry,lockedPreview,...approvedSnapshots]) {
    assert.match(pin.sha256,/^[a-f0-9]{64}$/u)
  }
  assert.equal(new Set(approvedSnapshots.map(value=>value.path)).size,7)
  assert.ok(approvedSnapshots.every(value=>value.comparable===false))
})

test('all missing references stay blocked and use the current diagnostic fixture identity', async ()=>{
  const manifest = JSON.parse(await readFile(new URL('./visual-reference-gaps.json', import.meta.url), 'utf8'))
  assert.equal(manifest.count, 21)
  assert.equal(manifest.rows.length, manifest.count)
  assert.equal(new Set(manifest.rows.map(row=>row.id)).size, manifest.count)
  assert.ok(manifest.rows.every(row=>row.status === 'BLOCKED' && row.fixtureVersion === fixtureVersion))
})

test('exact PNG dimensions are validated and work is bounded', () => {
  assert.deepEqual(pngSize(header()),{width:2,height:3})
  assert.throws(()=>pngSize(header(2049,1)),/bounds|bounded/u)
  assert.throws(()=>pngSize(Buffer.alloc(33)),/IHDR/u)
  assert.throws(()=>pngSize(header(0,1)),/bounded/u)
})

test('missing, changed, and path-escaping golden references fail closed', async t=>{
  const temporary = await mkdtemp(join(tmpdir(),'vdcg-test-'))
  t.after(()=>rm(temporary,{recursive:true,force:true}))
  const dir=join(temporary,'ref')
  await mkdir(dir)
  const bytes=header()
  const pin={path:'sample.png',sha256:sha256(bytes),width:2,height:3}
  await writeFile(join(dir,pin.path),bytes)
  assert.deepEqual(await readReference(dir,pin),bytes)
  await assert.rejects(readReference(undefined,pin),/not provisioned/u)
  await assert.rejects(readReference(dir,{...pin,width:4}),/dimensions/u)
  await assert.rejects(readReference(dir,{...pin,sha256:'f'.repeat(64)}),/mismatch/u)
  await assert.rejects(readReference(dir,{...pin,path:'../foo.png'}),/invalid/u)
  await writeFile(join(temporary,'outside.png'),bytes)
  await symlink(join(temporary,'outside.png'),join(dir,'foreign.png'))
  await assert.rejects(readReference(dir,{...pin,path:'foreign.png'}),/escapes/u)
})

test('only bytes matching the independently pinned owner HTML are passed to the renderer', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'vdcg-html-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const html='<main>Approved reference test fixture</main>'
  const pin={path:'source.html',sha256:sha256(html)}
  await writeFile(join(dir,pin.path),html)
  assert.equal(await readApprovedPreview(dir,pin),html)
  await writeFile(join(dir,pin.path),'<main>Unapproved replacement</main>')
  await assert.rejects(readApprovedPreview(dir,pin),/mismatch/u)
})

test('reference matching requires all capture conditions', ()=>{
  const meta={profile:'mobile',language:'en',state:'home',width:390,height:844,dpr:1,fixture:'locked-state',
    fontContract:'locked-fonts',chromiumVersion:'153.0.0.0',platform:'linux'}
  const pin={...meta,comparable:true}
  assert.equal(matchReference([pin],meta),pin)
  assert.equal(matchReference([pin],{...meta,dpr:2}),undefined)
  assert.equal(matchReference([pin],{...meta,fontContract:undefined}),undefined)
  assert.equal(matchReference([approvedSnapshots[0]],meta),undefined)
})

test('pixel comparison detects color and alpha differences with deterministic artifact bytes', ()=>{
  const old=Uint8ClampedArray.from([50,50,50,255, 255,255,255,0, 255,0,0,255])
  const next=Uint8ClampedArray.from([50,50,50,255, 255,255,255,10, 255,1,0,255])
  const {changedPixels,comparedPixels,diff}=comparePixels(old,next)
  assert.equal(changedPixels,2); assert.equal(comparedPixels,3)
  assert.deepEqual([...diff],[25,25,25,255, 255,0,64,255, 255,0,64,255])
  assert.equal(comparePixels(old,old).changedPixels,0)
  assert.throws(()=>comparePixels(old,next.subarray(0,5)),/Incomparable/u)
})

test('locked shell rules detect outer decoration, displaced header and wrong shortcut/card counts', ()=>{
  const info={windowWidth:390,windowHeight:844,pageWidth:390,
    header:{top:12,bottom:60,left:16,right:374},
    footer:{top:785,bottom:844},
    main:{top:70,bottom:785},
    heading:{fontFamily:'system-ui',fontSize:'19px',fontWeight:'750',textAlign:'center'},
    shell:{backgroundColor:'rgb(255, 255, 255)',borderRadius:'0px',borderTopWidth:'0px',backgroundImage:'none',boxShadow:'none'},
    headingBounds:{left:60,right:330},headerControls:[{right:60},{left:330}],whiteCanvas:true,homeCards:3,bottomShortcuts:4}
  assert.deepEqual(inspectLayout(info),[])
  assert.deepEqual(lockedGeometryRules('home',info),[])
  assert.deepEqual(lockedGeometryRules('home',{...info,homeCards:2,bottomShortcuts:3,headingBounds:{left:6,right:200},
    shell:{...info.shell,borderRadius:'12px'}}),
  ['V1-no-outer-decoration','V1-centered-bold-title-menu-left-back-right','V1-four-bottom-shortcuts','V1-exactly-three-home-cards'])
  assert.deepEqual(inspectLayout({...info,pageWidth:520,main:{top:6,bottom:800}}),
    ['horizontal-overflow','header-overlaps-content','content-region-overlaps-footer'])
})
