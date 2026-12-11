import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import { auditProfiles, auditLocales, fixtureVersion, fixtureTime, approvedPackage, pngSize, sha256,
  readApprovedPreview, comparePixels, inspectLayout } from './visual-contract.mjs'
import { approvedSnapshots, lockedRegistry, lockedPreview, lockedGeometryRules } from './visual-pins.mjs'

const fixturePath = '/scripts/omair/visual-fixture.html'
const origin = 'http://127.0.0.1:4197'
const fontContract = 'repository-fontsource-lockfile-system-fallback'
const timeout = 6000
const out = resolve(process.argv[2] ?? 'web-e2e-reports/vdcg')
const report = {
  mode: 'report-only', scope: 'isolated rendered Daily Ledger shell; not physical device acceptance',
  visualReference: {package:approvedPackage,registry:lockedRegistry,preview:lockedPreview,archivedSnapshots:approvedSnapshots}, fixtureVersion, time: fixtureTime, fontContract,
  profiles: auditProfiles.map(({id,width,height})=>({id,width,height,dpr:1})),
  locales: auditLocales, checks: [], limits: [
    'Daily Ledger Home, drawer, Business overview and first expanded row pilot; other owner states are not certified.',
    'No private reference is retrieved by CI. When provisioned, expected pixels are rendered from the immutable owner-approved HTML, never from current product.',
    'Fixture interactions do not certify native IME, hardware, or managed provider behavior.',
  ],
}

function record(result) { report.checks.push(result) }
function errorText(error) { return (error?.message ?? String(error)).split('\n')[0].slice(0, 250) }

async function start(server) {
  let serverOutput = ''
  let failure
  server.once('error', error=>{failure=error})
  server.stdout.on('data', chunk => { serverOutput = (serverOutput + chunk).slice(-4096) })
  for (let i=0; i<75; i++) {
    if (failure) throw failure
    if (server.exitCode !== null) throw new Error('Isolated fixture Vite server exited before startup')
    if (serverOutput.includes(origin)) {
      const response = await fetch(origin + fixturePath, {redirect:'error',signal:AbortSignal.timeout(timeout)})
      if (!response.ok) throw new Error('Fixture server returned HTTP '+response.status)
      return
    }
    await delay(200)
  }
  throw new Error('Isolated Vite startup timed out')
}

async function stop(server) {
  if (!server?.pid || server.exitCode !== null || server.signalCode !== null) return
  const closed = once(server, 'close').catch(()=>{})
  server.kill('SIGTERM')
  await Promise.race([closed,delay(1500)])
  if (server.exitCode === null && server.signalCode === null) server.kill('SIGKILL')
}

async function metrics(page) {
  return page.evaluate(() => {
    const rect = node => {
      const result = node?.getBoundingClientRect()
      if (!result) return null
      const {top,right,bottom,left,width,height} = result
      return {top,right,bottom,left,width,height}
    }
    const style = node => {
      if (!node) return null
      const value = getComputedStyle(node)
      const {fontFamily,fontWeight,fontSize,lineHeight,color,backgroundColor,backgroundImage,
        borderTopWidth,borderRadius,boxShadow,textAlign,position,gap,padding} = value
      return {fontFamily,fontWeight,fontSize,lineHeight,color,backgroundColor,backgroundImage,
        borderTopWidth,borderRadius,boxShadow,textAlign,position,gap,padding}
    }
    const shell = document.querySelector('.module-shell')
    const header = shell?.querySelector('.ms-header')
    const heading = header?.querySelector('h1')
    const footer = shell?.querySelector('.ms-bottom')
    const scroll = shell?.querySelector('.ms-scroll')
    const headerControls = [...(header?.querySelectorAll('button') ?? [])].map(rect)
    const background = style(shell)
    const box = rect(scroll)
    const row = rect(shell?.querySelector('.ms-period-area'))
    const main = box && row ? {...box,top:row.top} : null
    return {
      windowWidth:innerWidth,windowHeight:innerHeight,pageWidth:document.documentElement.scrollWidth,
      header:rect(header),footer:rect(footer),main,headerControls,headingBounds:rect(heading),
      heading:style(heading),shell:background,toolbar:style(shell?.querySelector('.ms-toolbar')),
      footerStyle:style(footer), whiteCanvas:background?.backgroundColor === 'rgb(255, 255, 255)',
      devicePixelRatio,language:document.documentElement.lang,text:heading?.textContent,
      fonts:[...document.fonts].filter(font=>font.status==='loaded').map(font=>({family:font.family,weight:font.weight})),
      homeCards:shell?.querySelectorAll('.ms-card').length,
      bottomShortcuts:footer?.querySelectorAll('button').length,
      styles: [...(shell?.querySelectorAll('.ms-card,.ms-summary,.ms-period,.ms-modules') ?? [])].slice(0,15).map(node=>({className:node.className,bounds:rect(node),style:style(node)})),
    }
  })
}

async function canvasComparison({expected,actual,compare}) {
  const read = async data => {
    const input = Uint8Array.from(atob(data), c => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([input],{type:'image/png'}))
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width; canvas.height = bitmap.height
    const ctx = canvas.getContext('2d', {willReadFrequently:true})
    ctx.drawImage(bitmap,0,0); bitmap.close()
    return {canvas,ctx,pixels:ctx.getImageData(0,0,canvas.width,canvas.height).data}
  }
  const a = await read(expected), b = await read(actual)
  if (a.canvas.width !== b.canvas.width || a.canvas.height !== b.canvas.height) throw new Error('Incomparable PNG dimensions')
  const {changedPixels,comparedPixels,diff} = compare(a.pixels,b.pixels)
  a.ctx.putImageData(new ImageData(diff,a.canvas.width,a.canvas.height),0,0)
  return {changedPixels, comparedPixels, image:a.canvas.toDataURL('image/png').split(',')[1]}
}

async function settleCapture(page, container) {
  await page.evaluate(selector => {
    window.scrollTo(0,0)
    const scroll = document.querySelector(selector)
    if (scroll) scroll.scrollTop = 0
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  },container)
}
async function renderApprovedBusiness(context, state) {
  const approved = await readApprovedPreview(process.env.ORBIS_APPROVED_VISUAL_DIR,lockedPreview)
  const reference = await context.newPage()
  try {
    await reference.route('**/*',route=>route.abort())
    await reference.clock.setFixedTime(new Date(fixtureTime))
    await reference.setContent(approved,{waitUntil:'load',timeout})
    await reference.locator('button[data-go="business"]').click({timeout})
    await reference.locator('#title').filter({hasText:'Simple Business Accounts'}).waitFor({timeout})
    if (state === 'business-details') {
      await reference.locator('button[data-detail]').first().click({timeout})
      await reference.locator('.details [data-edit]:enabled').waitFor({timeout})
      await reference.locator('.details [data-delete]:enabled').waitFor({timeout})
    }
    await reference.evaluate(()=>document.fonts.ready.then(()=>true))
    await settleCapture(reference,'#scroll')
    return await reference.screenshot({animations:'disabled',caret:'hide',scale:'css',timeout})
  } finally { await reference.close() }
}

async function pixels(page, context, actual, directory) {
  if (context.language !== 'en' || !['business','business-details'].includes(context.state)) {
    return {status:'BLOCKED', reason:'Locked reference is English only; Home demo uses different illustrative balances'}
  }
  if (context.state === 'business-details' && !context.writableEnglishDetails) {
    return {status:'BLOCKED', reason:'Actual fixture does not show both writable detail controls'}
  }
  let expected
  try { expected = await renderApprovedBusiness(page.context(),context.state) }
  catch (error) { return {status:'BLOCKED', reason:errorText(error)} }
  const a = pngSize(actual), e = pngSize(expected)
  if (a.width !== e.width || a.height !== e.height) return {status:'BLOCKED',reason:'Image dimensions differ; never resize or crop the reference'}
  await writeFile(resolve(directory,'expected.png'),expected)
  // The two serialized functions are static test code; image inputs are bounded strings.
  const inputs = JSON.stringify({expected:expected.toString('base64'),actual:actual.toString('base64')})
  const evaluate = '(' + canvasComparison.toString() + ')({...'+inputs+',compare:'+comparePixels.toString()+'})'
  const {changedPixels,comparedPixels,image} = await page.evaluate(evaluate)
  await writeFile(resolve(directory,'difference.png'),Buffer.from(image,'base64'))
  return {status:changedPixels ? 'DIAGNOSTIC DIFFERENCE' : 'DIAGNOSTIC MATCH', changedPixels, comparedPixels,
    referenceHtmlSha256:lockedPreview.sha256, expectedSha256:sha256(expected), artifact:'difference.png',
    scope:'Matching viewport, locale, synthetic rows and capture conditions; reference prose does not approve pixel-exact parity'}
}

async function screenshot(page, profile, language, state, browserVersion) {
  const folder = resolve(out,[profile.id,language,state].join('-'))
  await mkdir(folder,{recursive:true})
  await settleCapture(page,'.ms-scroll')
  const info = await metrics(page)
  const context = {profile:profile.id,language,state,width:profile.width,height:profile.height,dpr:1,
    fixture:fixtureVersion,fontContract,chromiumVersion:browserVersion,platform:process.platform,
    captureState:'top-of-view, no focus highlight',
    writableEnglishDetails:language === 'en' && state === 'business-details' &&
      await page.getByRole('button',{name:'Edit',exact:true}).and(page.locator('.dl-business-detail-actions button:enabled')).count() === 1 &&
      await page.getByRole('button',{name:'Delete',exact:true}).and(page.locator('.dl-business-detail-actions button:enabled')).count() === 1}
  const geometry = [...inspectLayout(info),...lockedGeometryRules(state,info)]
  const buffer = await page.screenshot({path:resolve(folder,'actual.png'),animations:'disabled',caret:'hide',scale:'css',timeout})
  let comparison
  try { comparison = await pixels(page,context,buffer,folder) }
  catch (error) { comparison={status:'BLOCKED',reason:errorText(error)} }
  const result = {context, status:geometry.length?'FINDINGS':'GEOMETRY OBSERVED', geometry, pixels:comparison, metrics:info, actualSha256:sha256(buffer)}
  await writeFile(resolve(folder,'manifest.json'),JSON.stringify(result,null,2)+'\n')
  record(result)
}

async function interaction(page, profile, language) {
  const checks = {}
  const opener = page.locator('.ms-header button').first()
  await opener.focus()
  await page.keyboard.press('Enter')
  const dialog = page.locator('dialog[open]')
  await dialog.waitFor({timeout})
  checks.keyboardOpenedDialog = await dialog.isVisible()
  const screenshotName = profile.id+'-'+language+'-navigation-dialog.png'
  await page.screenshot({path:resolve(out,screenshotName),animations:'disabled',caret:'hide',scale:'css',timeout})
  checks.dialogBounds = await dialog.boundingBox()
  const group = dialog.locator('summary').last()
  await group.focus()
  await page.keyboard.press('Enter')
  checks.keyboardExpandedNavigation = await group.locator('..').getAttribute('open') !== null
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden',timeout})
  checks.keyboardDismissedDialog = true
  checks.focusRestoredToOpener = await opener.evaluate(node=>node===document.activeElement)
  await page.locator('.ms-card').last().click({timeout})
  await page.locator('.module-shell[data-page="business"]').waitFor({timeout})
  checks.navigatedToBusiness = true
  const fail = Object.values(checks).some(value=>value===false || value===null)
  return {status:fail?'FINDINGS':'OBSERVED',screenshotName,checks}
}

async function runProfile(browser, profile, language) {
  const context = await browser.newContext({viewport:{width:profile.width,height:profile.height},
    deviceScaleFactor:1,isMobile:profile.isMobile,hasTouch:profile.hasTouch,
    timezoneId:'Asia/Kolkata',locale:auditLocales[language],colorScheme:'light',reducedMotion:'reduce',serviceWorkers:'block'})
  try {
    await context.route('**/*',route => {
      const url = new URL(route.request().url())
      return url.origin === origin && route.request().method() === 'GET' ? route.continue() : route.abort()
    })
    const page = await context.newPage()
    await page.clock.setFixedTime(new Date(fixtureTime))
    await page.goto(origin + fixturePath + '?locale=' + language,{waitUntil:'load',timeout})
    await page.locator('.module-shell[data-page="home"]').waitFor({timeout})
    await page.evaluate(()=>document.fonts.ready.then(()=>true))
    await screenshot(page,profile,language,'home',browser.version())
    record({profile:profile.id,language,state:'keyboard-menu-and-navigation',...await interaction(page,profile,language)})
    await screenshot(page,profile,language,'business',browser.version())
    await page.locator('button.dl-business-row').first().click({timeout})
    await page.locator('.dl-business-detail-head').first().waitFor({timeout})
    await screenshot(page,profile,language,'business-details',browser.version())
  } catch(error) {
    record({profile:profile.id,language,status:'BLOCKED',reason:errorText(error)})
  } finally { await context.close() }
}

await mkdir(out,{recursive:true})
let server, browser
try {
  const executablePath = process.env.KHATA_CHROMIUM_EXECUTABLE
  browser = await chromium.launch({timeout:12000,...(executablePath?{executablePath}:{})})
  report.chromiumVersion = browser.version()
  server = spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4197','--strictPort'],
    {env:{...process.env,NO_COLOR:'1'},stdio:['ignore','pipe','ignore']})
  await start(server)
  for (const profile of auditProfiles) for (const language of Object.keys(auditLocales)) {
    await runProfile(browser,profile,language)
  }
} catch (error) {
  record({status:'BLOCKED',stage:browser?'isolated-fixture-server':'chromium-startup',reason:errorText(error)})
} finally {
  try { await browser?.close() } finally {
    await stop(server)
    await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n')
    console.log('VDCG report-only:',report.checks.length,'evidence records; see',resolve(out,'report.json'))
  }
}
