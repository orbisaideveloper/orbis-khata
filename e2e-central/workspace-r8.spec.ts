import {expect,test,type Locator,type Page,type TestInfo} from '@playwright/test'
import {emptyStatementRelay} from './statement-relay-fixture'

const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,content-type'}
const widths=[320,321,360,375,390,393,480,600,730,731,767,768,834,1023,1024,1280,1365,1440,1920,2560]
const longName='Shubho Traders and Supply Agency Private Limited — শুভ ট্রেডার্স অ্যান্ড সাপ্লাই এজেন্সি'

async function checkGuide(scope:Locator, info:TestInfo, dailyAvailable:boolean) {
  await expect(scope.locator('[data-workspace-card=daily] button.r8-open')).toHaveCount(dailyAvailable?1:0)
  await expect(scope.locator('[data-workspace-card=daily] .planned.r8-open')).toHaveCount(dailyAvailable?0:1)
  await expect(scope.locator('.r8-feature-guide')).not.toHaveAttribute('open','')
  await scope.locator('.r8-feature-guide summary').click()
  await expect(scope.locator('[data-guide-card=khata]')).toBeVisible()
  await expect(scope.locator('[data-guide-card=results]')).toContainText('QR')
  // Measure the real resolved foreground/background pair, including CSS variables.
  const guideContrast=await scope.locator('.r8-guide-mini, .r8-guide-icon').evaluateAll(elements=>{
    const luminance=(color:string)=>{
      const channels=color.match(/[0-9.]+/g)?.slice(0,3).map(Number)??[]
      if(channels.length!==3)throw Error('Unmeasured solid color')
      const linear=channels.map(channel=>channel/255).map(value=>value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4)
      return 0.2126*linear[0]+0.7152*linear[1]+0.0722*linear[2]
    }
    return elements.map(element=>{
      const style=getComputedStyle(element)
      const [a,b]=[luminance(style.color),luminance(style.backgroundColor)].sort((x,y)=>x-y)
      return {name:element.closest('[data-guide-card]')?.getAttribute('data-guide-card')??'guide',ratio:(b+0.05)/(a+0.05)}
    })
  })
  const expectedNames=['guide','khata',...(dailyAvailable?['daily']:[]),'lottery','customer','results']
  expect(guideContrast.map(pair=>pair.name)).toEqual(expectedNames)
  for(const pair of guideContrast)expect(pair.ratio,pair.name).toBeGreaterThanOrEqual(4.5)
  await info.attach(dailyAvailable?'guide-contrast-enabled':'guide-contrast-disabled',{body:JSON.stringify(guideContrast),contentType:'application/json'})

  await expect(scope.locator('[data-guide-card=daily]')).toHaveCount(dailyAvailable?1:0)
  await scope.locator('.r8-feature-guide summary').click()
}

async function checkGeometry(page:Page, scope:Locator, info:TestInfo, dailyAvailable:boolean) {
  const dimensions=info.project.name==='central-mobile'?widths.filter(w=>w<=730):widths.filter(w=>w>730)
  const measurements=[]
  for(const width of dimensions){
    await page.setViewportSize({width,height:900})
    for(const language of ['bn','en','hi']){
      await scope.locator('.r8-header select').selectOption(language)
      await page.evaluate(()=>document.fonts.ready)
      for(const arranging of [false,true]){
        if((await scope.locator('.r8-arrange').getAttribute('aria-pressed'))!==String(arranging))await scope.locator('.r8-arrange').click()
        for(const group of ['main','tools']){
          const boxes=await scope.locator(`[data-workspace-group="${group}"] .workspace-card`).evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {w:r.width,h:r.height}}))
          expect(boxes).toHaveLength(group==='main'?2:3)
          expect(boxes.every(b=>b.w===boxes[0].w&&b.h===boxes[0].h),JSON.stringify({width,language,arranging,group,boxes})).toBe(true)
          measurements.push({width,language,arranging,group,boxes})
        }
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true); expect(await page.locator('main.phone').evaluate(element=>element.getBoundingClientRect().width)).toBe(width)
        expect(await scope.locator('.r8-brand').evaluate(n=>n.getBoundingClientRect().right<=document.querySelector('.r8-header select')!.getBoundingClientRect().left)).toBe(true)
      }
    }
  }
  await info.attach(dailyAvailable?'workspace-geometry-enabled':'workspace-geometry-disabled',{body:JSON.stringify(measurements),contentType:'application/json'})
  await expect(scope.locator('[data-workspace-card=daily] .r8-star')).toHaveCount(1)
  if(dailyAvailable)await expect(scope.locator('[data-workspace-card=daily] .r8-star')).toBeEnabled()
  else await expect(scope.locator('[data-workspace-card=daily] .r8-star')).toBeDisabled()
}

test('approved R8 workspace exact group geometry, guide, identity and favorite',async({page},info)=>{
  test.setTimeout(90000)
  let profileName=longName
  await page.addInitScript(({customer})=>{
    localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}))
    localStorage.setItem('orbis-khata-ui-language-v1','bn')
  },{customer})
  await page.route('https://admin.example.test/**',route=>{
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
    const p=new URL(route.request().url()).pathname
    if(p.endsWith('/profile'))return route.fulfill({headers,json:{version:'orbis.customer.profile.v1',customer,profile:{name:profileName,address:null,alternatePhone:null,dateOfBirth:null,gender:null},contact:{email:null,phone:null}}})
    return route.fulfill({headers,json:{version:'orbis.customer.v1',customer}})
  })
  await page.route('https://data.example.test/**',async route=>{
    if(await emptyStatementRelay(route))return
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
    throw Error('Unexpected financial request '+route.request().url())
  })
  await page.goto('/')
  const scope=page.locator('.workspace-r8')
  await expect(scope.locator('.workspace-name')).toHaveText(longName)
  await expect(scope.locator('.r8-account-id')).toContainText(customer.displayId)
  // The Android reviewer reads this exact ID-only marker using querySelector.
  const reviewerId=scope.locator('.orbis-account-id')
  await expect(reviewerId).toHaveCount(1)
  await expect(reviewerId).toBeVisible()
  await expect(reviewerId).toHaveText(customer.displayId,{useInnerText:true})
  expect(await page.locator('main').evaluate(main=>main.querySelector('.orbis-account-id')?.textContent?.trim())).toBe(customer.displayId)
  await expect(scope.locator('[data-workspace-card]')).toHaveCount(5)
  await expect(scope.locator('[data-workspace-card=farm]')).toHaveCount(0)
  // Test exact disabled state first, not a relaxed expected count.
  await checkGuide(scope,info,false)
  await checkGeometry(page,scope,info,false)
  // Verify actual enabled flag in an independent localhost origin using the
  // real availability module, not a mock or production feature toggle.
  await page.goto('http://127.0.0.1:4192')
  await expect(scope.locator('.workspace-name')).toHaveText(longName)
  await expect(reviewerId).toHaveText(customer.displayId,{useInnerText:true})
  await expect(scope.locator('[data-workspace-card]')).toHaveCount(5)
  await checkGuide(scope,info,true)

  await checkGeometry(page,scope,info,true)
  await scope.locator('.r8-header select').selectOption('bn')
  await scope.locator('[data-workspace-card=customer] .workspace-card-controls button:last-child').click()
  await expect(scope.locator('[data-workspace-group=tools] .workspace-card').first()).toHaveAttribute('data-workspace-card','lottery')
  await scope.locator('[data-workspace-card=customer] .workspace-card-grip').click()
  await expect(scope.locator('[data-workspace-group=tools] .workspace-card').first()).toHaveAttribute('data-workspace-card','customer')
  await scope.locator('[data-workspace-card=customer] .r8-star').click()
  await expect(scope.locator('[data-workspace-group=pin] [data-workspace-card=customer]')).toHaveCount(1)
  await expect(scope.locator('[data-workspace-card=customer]')).toHaveCount(1)
  await page.reload()
  await expect(scope.locator('[data-workspace-group=pin] [data-workspace-card=customer]')).toHaveCount(1)
  await scope.locator('.r8-arrange').click()
  await scope.locator('[data-workspace-card=customer] .r8-star').click()
  await scope.locator('.r8-arrange').click()
  await expect(scope.locator('[data-workspace-group=pin]')).toHaveCount(0)
  profileName='শুভ ট্রেডার্স'
  await page.reload()
  await expect(scope.locator('.workspace-name')).toHaveText(profileName)
  await expect(reviewerId).toHaveText(customer.displayId,{useInnerText:true})
  for(const [width,height,label] of (info.project.name==='central-mobile'?[[390,844,'phone']]:[[834,1194,'tablet'],[1920,1080,'wide'],[2560,1440,'ultrawide']]) as [number,number,string][]){
    await page.setViewportSize({width,height})
    await page.evaluate(()=>document.fonts.ready)
    if(width>=1920) expect(await scope.locator('.r8-main').evaluate(e=>e.getBoundingClientRect().width)).toBeGreaterThan(1300)
    await page.screenshot({path:info.outputPath('r8-'+label+'.png'),fullPage:true,scale:'css'})
  }
})
