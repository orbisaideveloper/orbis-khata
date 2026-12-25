import {expect,test} from '@playwright/test'
import {emptyStatementRelay} from './statement-relay-fixture'
const actor={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
test('isolated owner contact selection and exact rates never dial or mutate real records',async({page})=>{
 await page.addInitScript(()=>{
  const answers:(string|Error)[]=[new DOMException('Cancelled','AbortError'),'+1 (202) 555-0100',new Error('Unavailable'),'+1 (202) 555-0101']
  const calls:unknown[]=[]
  Object.defineProperty(navigator,'contacts',{configurable:true,value:{select:async(fields:string[],options:unknown)=>{calls.push({fields,options});const answer=answers.shift();if(answer instanceof Error)throw answer;return answer?[{tel:[answer]}]:[]}}})
  Object.assign(window,{contactFixtureCalls:calls})
  document.addEventListener('click',e=>{const link=(e.target as HTMLElement).closest('a[href^="tel:"]');if(link){e.preventDefault();document.body.dataset.dialProof=link.getAttribute('href')??''}})
 })
 await page.goto('/e2e-central/fixtures/owner-misc-controls.html')
 const contacts=page.getByRole('region',{name:'Contact fixtures'}),pick=contacts.getByRole('button',{name:'Choose from contacts',exact:true}).first(),lotteryPick=contacts.getByRole('button',{name:'Choose from contacts',exact:true}).last(),phone=contacts.getByLabel('Fixture phone')
 await phone.fill('not a phone');await expect(contacts.getByRole('link',{name:'Dial number'})).toHaveCount(0)
 await pick.click();await expect(phone).toHaveValue('not a phone')
 await pick.click();await expect(phone).toHaveValue('+1 (202) 555-0100')
 const dial=contacts.getByRole('link',{name:'Dial number'});await expect(dial).toHaveAttribute('href','tel:+12025550100')
 await dial.click();await expect(page.locator('body')).toHaveAttribute('data-dial-proof','tel:+12025550100')
 await lotteryPick.click();await expect(contacts.getByRole('alert')).toBeVisible();await expect(page.getByTestId('lottery-number')).toBeEmpty()
 await lotteryPick.click();await expect(page.getByTestId('lottery-number')).toHaveText('+1 (202) 555-0101');await expect(contacts.getByRole('alert')).toHaveCount(0)
 expect(await page.evaluate(()=>Reflect.get(window,'contactFixtureCalls'))).toEqual(Array(4).fill({fields:['tel'],options:{multiple:false}}))
 const rateRegion=page.getByRole('region',{name:'Rate fixture'}),rate=rateRegion.getByLabel('Rate',{exact:true})
 await expect(rate).toHaveValue('30.54');await expect(rateRegion).toContainText('₹1,130.00');await rate.click();await expect(rate).toHaveValue('30.54054054')
 await rateRegion.getByLabel('Quantity',{exact:true}).click();await expect(rate).toHaveValue('30.54');await expect(page.getByTestId('exact-rate')).toHaveText('30.54054054')
 await rate.click();await rate.fill('31.125');await rateRegion.getByLabel('Quantity',{exact:true}).click();await expect(rate).toHaveValue('31.13');await expect(page.getByTestId('exact-rate')).toHaveText('31.125')
 await expect(rateRegion).toContainText('₹1,151.63')
})
test('isolated party ledger print share and recent bill read preserve exact scoped statement',async({page})=>{
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'}
 const seen:Record<string,unknown>[]=[];let failed=true
 const company='22222222-2222-4222-8222-222222222222',party='33333333-3333-4333-8333-333333333333'
 await page.addInitScript(({actor})=>{
  localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer:actor,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}))
  Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true})
  Object.defineProperty(navigator,'share',{configurable:true,value:async(data:{files:File[];title:string})=>{const file=data.files[0],bytes=new Uint8Array(await file.arrayBuffer());Reflect.set(window,'shareFixture',{title:data.title,name:file.name,type:file.type,header:new TextDecoder().decode(bytes.slice(0,5)),size:bytes.length})}})
  const descriptor=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'contentWindow')!
  Object.defineProperty(HTMLIFrameElement.prototype,'contentWindow',{configurable:true,get(){const frame=descriptor.get!.call(this);if(frame)frame.print=()=>Reflect.set(window,'printFixture',frame.document.body.textContent);return frame}})
 },{actor})
 await page.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer:actor}}))
 await page.route('https://data.example.test/**',async route=>{
  if(await emptyStatementRelay(route))return
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
  const {operation,input}=route.request().postDataJSON();expect(operation).toBe('report');seen.push(input);expect(input).toMatchObject({company,party,from:'0001-01-01'})
  if(failed){failed=false;return route.fulfill({headers,status:503,json:{code:'OFFLINE'}})}
  const entries=input.offset===0?[{kind:'receipt',reversed:false}]:[{kind:'sale',reversed:false,effective_date:'2026-10-24',reference:'FIX-1',amount_minor:'113000'}]
  return route.fulfill({headers,json:{data:{entries,count:51}}})
 })
 await page.goto('/e2e-central/fixtures/owner-misc-controls.html')
 const ledger=page.getByRole('region',{name:'Ledger fixture'})
 await expect(ledger.locator('.professional-ledger')).toContainText('₹1,130.00')
 await ledger.getByRole('button',{name:'Print',exact:true}).click()
 await expect.poll(()=>page.evaluate(()=>Reflect.get(window,'printFixture'))).toContain('FIX-1')
 const printed=await page.evaluate(()=>Reflect.get(window,'printFixture'));expect(printed).toContain('Fixture party');expect(printed).toContain('₹1,130.00')
 await expect(page.locator('iframe')).toHaveCount(0)
 await ledger.getByRole('button',{name:'Share',exact:true}).click()
 await expect.poll(()=>page.evaluate(()=>Reflect.get(window,'shareFixture'))).toMatchObject({title:'Fixture party',type:'application/pdf',header:'%PDF-'})
 expect((await page.evaluate(()=>Reflect.get(window,'shareFixture'))).size).toBeGreaterThan(1024)
 const recent=ledger.getByRole('button',{name:'Recent bills',exact:true});await recent.click();await expect(ledger.getByText('Could not read. Retry.',{exact:true})).toBeVisible()
 await recent.click();await expect(ledger.locator('.party-activity')).toContainText('2026-10-24 · FIX-1 · ₹1,130.00')
 expect(seen.map(r=>r.offset)).toEqual([0,0,50]);await expect(page.getByTestId('ledger-mutations')).toHaveText('0')
})
