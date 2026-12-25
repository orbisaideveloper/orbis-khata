import { emptyStatementRelay } from './statement-relay-fixture';
import {test,expect,type Page,type Request,type Response} from '@playwright/test';
import {runLottery,type LotteryInput} from '../src/lottery/service';
import {currentWorkspaceRead} from './workspace-read-evidence.mjs';
// Exercise the same bundled application as the recovery and statement journeys.
// The fixture derives CORS and session storage from this origin.
test.use({baseURL:'http://127.0.0.1:4188'});

async function reviewReceivable(page: Page) {
 const oldViewport=page.viewportSize()!;
 await page.setViewportSize({width:393,height:852});
 await page.getByLabel('Dashboard period').getByRole('button',{name:'Today',exact:true}).click();
 const tabs=page.getByLabel('Accounting workspace sections').getByRole('button');
 const boxes=await Promise.all((await tabs.all()).map(tab=>tab.boundingBox()));
 expect(boxes.map(box=>box?.y)).toEqual([boxes[0]?.y,boxes[0]?.y,boxes[0]?.y,boxes[3]?.y,boxes[3]?.y,boxes[3]?.y]);
 expect(boxes[0]!.width).toBeGreaterThan(boxes[1]!.width);
 expect(boxes[3]!.y).toBeGreaterThan(boxes[0]!.y);
 await expect(tabs.first()).toHaveCSS('background-color','rgb(231, 246, 238)');
 expect(boxes.map(box=>box?.height)).toEqual([36,36,36,36,36,36]);
 await page.screenshot({path:test.info().outputPath('review-01-dashboard.png')});
 const dashboardReceivable=page.getByRole('button',{name:/^Receivable/});
 await expect(dashboardReceivable).toContainText('₹1,060.80');
 await dashboardReceivable.click();
 const party=page.getByRole('button',{name:/^Test seller/});
 await party.click();
 const dialog=page.getByRole('dialog',{name:'Test seller'});
 await expect(dialog.getByRole('button',{name:'7 days'})).toHaveAttribute('aria-pressed','true');
 await expect(dialog.getByRole('button',{name:'7 days'})).toHaveCSS('background-color','rgb(231, 246, 238)');
 await expect(dialog.getByText(/24 Oct 2026/)).toBeVisible();
 const statement=dialog.getByRole('table');
 await expect(statement.getByRole('columnheader')).toHaveText(['Date','Bill','Payment','Balance']);
 const dayRow=statement.locator('tbody tr').filter({hasText:'30 Oct 2026'});
 await expect(dayRow.locator('td')).toHaveText(['₹760.80','₹200.00','₹1,060.80']);
 await expect(statement.locator('tbody tr')).toHaveCount(1);
 await expect(statement.locator('tfoot td')).toHaveText(['₹760.80','₹200.00','₹1,060.80']);
 await expect(dialog.getByText(/80 tickets/)).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath('review-02-party-7.png')});
 const day=dayRow.getByRole('button');
 await day.click();
 const detail=dialog.getByRole('region',{name:'Day details'});
 await expect(detail.getByText('Dispatched tickets',{exact:true})).toBeVisible();
 await expect(detail.getByText('Today’s bill',{exact:true})).toBeVisible();
 const billLabels=await detail.locator('.lottery-day-receipt dt').allTextContents();
 const netCommissionIndex=billLabels.indexOf('Net commission');
 expect(netCommissionIndex).toBeGreaterThanOrEqual(0);
 expect(billLabels[netCommissionIndex+1]).toBe('Today’s bill');
 await expect(detail.getByText('Payments (2)',{exact:true})).toBeVisible();
 const firstReceipt=detail.getByRole('article').filter({hasText:'Payment 1'});
 const secondReceipt=detail.getByRole('article').filter({hasText:'Payment 2'});
 await expect(firstReceipt.locator('dt')).toHaveText(['Cash','Bank','PWD']);
 await expect(firstReceipt.locator('dd')).toHaveText(['₹100.00','₹50.00','₹20.00']);
 await expect(secondReceipt.locator('dt')).toHaveText(['Cash']);
 await expect(secondReceipt.locator('dd')).toHaveText(['₹30.00']);
 await expect(detail.getByText(/PAY-FY|SAL-FY/)).toHaveCount(0);
 await expect(detail.getByText('Underpaid that day',{exact:false})).toBeVisible();
 await expect(detail.getByText('₹560.80',{exact:true})).toBeVisible();
 await expect(detail.getByRole('article')).toHaveCount(3);
 await expect(statement).toBeHidden();
 await page.screenshot({path:test.info().outputPath('review-06-day-detail.png')});
 await detail.getByRole('button',{name:'Back to statement'}).click();
 await expect(day).toBeFocused();
 await dialog.getByRole('button',{name:'15 days'}).click();
 await expect(dialog.getByRole('button',{name:'15 days'})).toHaveAttribute('aria-pressed','true');
 await expect(statement.locator('tbody tr')).toHaveCount(2);
 await expect(statement.locator('tfoot td')).toHaveText(['₹760.80','₹200.00','₹1,060.80']);
 await page.screenshot({path:test.info().outputPath('review-03-party-15.png')});
 await page.keyboard.press('Escape');
 await expect(party).toBeFocused();
 await party.click();
 await dialog.getByRole('button',{name:'Full ledger'}).click();
 await expect(dialog.getByRole('button',{name:'Full ledger'})).toHaveAttribute('aria-pressed','true');
 await expect(dialog.getByRole('table').locator('tfoot td')).toHaveText(['₹760.80','₹200.00','₹1,060.80']);
 await expect(dialog.getByRole('table').getByRole('button',{name:'20 Oct 2026'})).toBeVisible();
 await page.screenshot({path:test.info().outputPath('review-04-full-ledger.png')});
 await page.keyboard.press('Escape');
 await tabs.nth(1).click();
 await expect(tabs.nth(1)).toHaveCSS('background-color','rgb(231, 246, 238)');
 await expect(page.getByRole('button',{name:'Seller Sale',exact:true})).toHaveCSS('background-color','rgb(231, 246, 238)');
 await expect(page.getByLabel('Entry date for all sellers')).toBeVisible();
 await expect(page.locator('.lottery-seller-entry-header')).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath('review-05-daily-entry.png')});
 await tabs.first().click();
 await page.setViewportSize(oldViewport);
}
async function reviewPaymentLayout(page: Page) {
 const viewport=page.viewportSize()!;
 const cash=page.getByLabel('Payment Cash',{exact:true});
 const bank=page.getByLabel('Payment Bank',{exact:true});
 const pwd=page.getByLabel('Payment PWD',{exact:true});
 const form=page.locator('form').filter({has:cash});
 const total=form.getByRole('status',{name:'Total amount'});
 const labels=form.locator('.lottery-payment-methods > :is(label, .lottery-payment-entered) > span:first-child');
 const balanceCards=form.locator('.lottery-payment-balances .lottery-metric');
 await expect(labels).toHaveText(['Cash ₹','Bank ₹','PWD ₹','Total amount']);
 const type=await labels.evaluateAll(nodes=>nodes.map(node=>{
  const font=getComputedStyle(node);
  return [font.fontSize,font.fontWeight,font.fontFamily,font.color].join('|');
 }));
 expect(type).toHaveLength(4);
 expect(new Set(type).size).toBe(1);
 await expect(labels.last()).toHaveCSS('font-weight','700');
 await expect(total).toHaveText('₹0.00');
 await cash.fill('17427');
 await expect(total).toHaveText('₹17,427.00');
 await expect(balanceCards.last()).toContainText('credit');
 try {
  for(const width of [320,393,820,1366]){
   await page.setViewportSize({width,height:viewport.height});
   const [c,b,p,t,d,r]=await Promise.all([
    cash.boundingBox(),bank.boundingBox(),pwd.boundingBox(),total.boundingBox(),
    form.locator('input[type=date]').boundingBox(),form.getByRole('button',{name:/^Receive/}).boundingBox(),
   ]);
   for(const [left,right] of [[c,b],[p,t],[d,r]]){
    expect(left!.x).toBeLessThan(right!.x);
    expect(Math.abs(left!.y-right!.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(left!.height-right!.height)).toBeLessThanOrEqual(1);
   }
   expect(c!.width).toBeGreaterThan(b!.width);
   expect(p!.width).toBeLessThan(t!.width);
   expect(d!.width).toBeLessThan(r!.width);
   expect(await balanceCards.evaluateAll(cards=>cards.every(card=>card.scrollWidth<=card.clientWidth+1))).toBe(true);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
 } finally {
  await page.setViewportSize(viewport);
  await cash.fill('');
 }
 await expect(total).toHaveText('₹0.00');
}

async function lotteryBrowserFixture(page:Page,baseURL:string|undefined) {
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'};let state:unknown={};const methods:string[]=[];let failNextReceipt=false;
 const shares:Record<string,unknown>[]=[];
 const revocations:unknown[]=[];
 const replies=new Map<string,{request:string;result:unknown}>();
 let requestQueue=Promise.resolve();
 const headers={'access-control-allow-origin':new URL(baseURL!).origin,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'};
 await page.clock.setFixedTime(new Date('2026-10-30T10:00:00Z'));
 await page.addInitScript(customer=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));localStorage.setItem('orbis-khata-ui-language-v1','en');},customer);
 await page.route('https://admin.example.test/**',r=>r.fulfill({headers,json:{version:'orbis.customer.v1',customer}}));
 await page.route('https://data.example.test/**',async route=>{
        if(await emptyStatementRelay(route)) return;

  if(route.request().method()==='OPTIONS'){await route.fulfill({headers,status:204});return;}
  const {operation,input}=route.request().postDataJSON();if(operation==='companies'||operation==='retired-companies'){await route.fulfill({headers,json:{data:[]}});return;}if(operation==='party-sharing'){
   if(input.action==='list'){await route.fulfill({headers,json:{data:shares}});return;}
   if(input.action==='revoke'){
    revocations.push(input);
    const share=shares.find(row=>row.id===input.id);
    expect(share).toBeDefined();
    share!.status='revoked';
    await route.fulfill({headers,json:{data:{saved:true}}});return;
   }
   expect(input.action).toBe('invite');expect(input.recipient).toBe('ORB-U-ABCDEFGH');
   const source=await runLottery(state,{method:'getWorkspace',payload:{organizationId:input.organization}},customer.orbisIdentityId,()=>new Date('2026-10-30T10:00:00Z'));
   const party=source.result.parties.find((row:{id:string})=>row.id===input.party);expect(party).toBeDefined();
   shares.push({id:input.id,organizationId:input.organization,partyId:input.party,organization:source.result.organization.name,party:party.name,partyType:party.partyType,recipient:input.recipient,status:'pending',outgoing:true});
   await route.fulfill({headers,json:{data:{saved:true}}});return;
  }
  expect(operation).toBe('lottery');const request=input as LotteryInput;methods.push(request.method);
  // Match the production owner lock: reads and writes share one transaction queue.
  const previous=requestQueue;let unlock!:()=>void;
  requestQueue=new Promise<void>(resolve=>{unlock=resolve;});await previous;
  try{
   // Exercise a slow second receipt so a request-start check cannot pass as a save.
   if(request.method==='recordPayment'&&request.payload.totalAmountPaise==='3000')await new Promise(resolve=>setTimeout(resolve,150));
   if(failNextReceipt&&request.method==='recordPayment'){failNextReceipt=false;await route.fulfill({headers,json:{data:{lotteryError:'TEST_RECEIPT_FAILED'}}});return;}
   const prior=request.operationId?replies.get(request.operationId):undefined;
   if(prior){expect(prior.request).toBe(JSON.stringify(input));await route.fulfill({headers,json:{data:prior.result}});return;}
   const answer=await runLottery(state,request,customer.orbisIdentityId,()=>new Date('2026-10-30T10:00:00Z'));state=JSON.parse(JSON.stringify(answer.state));
   if(request.operationId)replies.set(request.operationId,{request:JSON.stringify(input),result:answer.result});
   await route.fulfill({headers,json:{data:answer.result}});
  }catch(error){await route.fulfill({headers,json:{data:{lotteryError:error instanceof Error?error.message:'ERROR'}}});}finally{unlock();}
 });
 return { customer, methods, shares, revocations, readState:()=>state,
  failNext:()=>{failNextReceipt=true;},
  seed:async (method:string,payload:Record<string,unknown>)=>{
   const result=await runLottery(state,{method,payload,operationId:crypto.randomUUID()},customer.orbisIdentityId,
    ()=>new Date('2026-10-30T10:00:00Z'));
   state=structuredClone(result.state);return result.result;
  },
 };
}

async function addParty(page:Page,type:string,name:string,rate:string){
 const orgId=await page.getByLabel('Accounting organization').inputValue();
 await page.getByRole('button',{name:type,exact:true}).click();
 await page.getByRole('button',{name:'+ Add '+type}).click();
 await page.getByLabel('Party name').fill(name);
 await page.getByLabel('Party fixed rate').fill(rate);
 if(type==='Seller'){
  await expect(page.getByLabel('Customer Orbis ID')).toBeEnabled();
  await page.getByLabel('Customer Orbis ID').fill('orb-u-abcdefgh');
  await expect(page.getByLabel('Customer Orbis ID')).toHaveValue('ORB-U-ABCDEFGH');
 }
 await page.getByLabel('Opening balance amount').fill(type==='Seller'?'500':'250');
 await page.getByLabel('Opening balance date').fill(type==='Seller'?'2026-10-20':'2026-10-29');
 // The master form closes only after the actual create and authoritative
 // workspace refresh. A click or request-start alone is not proof of saved data.
 const created=page.waitForResponse(response=>{
  const request=response.request();
  if(request.method()!=='POST'||response.url()!=='https://data.example.test/khata')return false;
  const body=request.postDataJSON();
  return body.operation==='lottery'&&body.input?.method==='createParty'&&
   body.input?.payload?.organizationId===orgId&&body.input?.payload?.name===name;
 }).then(async response=>{
  expect(response.ok()).toBe(true);
  const saved=(await response.json()).data;
  expect(saved).toMatchObject({name,organizationId:orgId,partyType:type.toUpperCase()});
  expect(typeof saved.id).toBe('string');
  expect(saved.id.length).toBeGreaterThan(0);
  return saved;
 });
 const visibleInWorkspace=page.waitForResponse(async response=>{
  const request=response.request();
  if(request.method()!=='POST'||response.url()!=='https://data.example.test/khata')return false;
  const body=request.postDataJSON();
  if(body.operation!=='lottery'||body.input?.method!=='getWorkspace'||body.input?.payload?.organizationId!==orgId)return false;
  const saved=await created;
  expect(response.ok()).toBe(true);
  const book=(await response.json()).data;
  return book.organization.id===orgId&&book.parties.some((party:{id:string})=>party.id===saved.id);
 });
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await Promise.all([created,visibleInWorkspace]);
 await expect(page.getByLabel('Party name')).toHaveCount(0);
}

test('independent lottery creates masters and verifies scoped customer link lifecycle',async({page,baseURL})=>{
 test.setTimeout(90000);
 const fixture=await lotteryBrowserFixture(page,baseURL);
 const {shares,revocations}=fixture;
 await page.goto('/');await page.locator('[data-workspace-card="lottery"] button.module').click();
 await page.getByLabel('Business organization name').fill('Independent lottery');
 const createdOrganization=page.waitForResponse(response=>{
  const request=response.request();
  if(request.method()!=='POST'||response.url()!=='https://data.example.test/khata')return false;
  const body=request.postDataJSON();
  return body.operation==='lottery'&&body.input?.method==='createOrganization'&&body.input?.payload?.name==='Independent lottery';
 }).then(async response=>{
  expect(response.ok()).toBe(true);
  const saved=(await response.json()).data;
  expect(saved.name).toBe('Independent lottery');
  expect(typeof saved.id).toBe('string');expect(saved.id.length).toBeGreaterThan(0);
  return saved.id as string;
 });
 const firstBook=page.waitForResponse(async response=>{
  const request=response.request();
  if(request.method()!=='POST'||response.url()!=='https://data.example.test/khata')return false;
  const body=request.postDataJSON();
  if(body.operation!=='lottery'||body.input?.method!=='getWorkspace')return false;
  const orgId=await createdOrganization;
  if(body.input?.payload?.organizationId!==orgId)return false;
  expect(response.ok()).toBe(true);
  const book=(await response.json()).data;
  expect(book.organization).toMatchObject({id:orgId,name:'Independent lottery'});
  return true;
 });
 await page.getByRole('button',{name:'Create',exact:true}).click();
 const [newOrgId]=await Promise.all([createdOrganization,firstBook]);
 await expect(page.getByLabel('Accounting organization')).toHaveValue(newOrgId);
 await expect(page.getByRole('button',{name:/^Net Profit/})).toBeVisible();
 const guide=page.getByRole('complementary',{name:'Lottery accounts guide',exact:true});
 await expect(guide).toHaveCount(0);
 await page.getByLabel('More options',{exact:true}).click();
 await page.getByRole('button',{name:'Help & Tutorials',exact:true}).click();
 const tutorialSwitch=page.getByRole('switch',{name:'Tutorials'});
 await expect(tutorialSwitch).not.toBeChecked();
 const [switchBounds,titleBounds]=await Promise.all([tutorialSwitch.boundingBox(),page.getByRole('heading',{name:'Tutorials',exact:true}).boundingBox()]);
 expect(switchBounds).not.toBeNull();
 expect(titleBounds).not.toBeNull();
 expect(switchBounds!.x).toBeGreaterThan(titleBounds!.x);
 await tutorialSwitch.check();
 await expect(guide).toHaveCount(0);
 await page.getByRole('button',{name:'Lottery accounts guide',exact:true}).click();
 await expect(guide).toBeVisible();
 const tabs=page.getByLabel('Accounting workspace sections');await tabs.getByRole('button',{name:'Masters',exact:true}).click();

 await expect(guide).toBeVisible();
 await addParty(page,'Seller','Test seller','10');await addParty(page,'Stockist','Test stockist','9');
 expect(shares).toHaveLength(1);await page.getByRole('button',{name:'Seller',exact:true}).click();await page.getByRole('button',{name:'Test seller',exact:true}).click();await expect(page.getByText('Pending acceptance',{exact:true})).toBeVisible();await expect(page.getByText('ORB-U-ABCDEFGH',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Close',exact:true}).click();
 const sellerLink=shares[0];
 shares.push({...sellerLink,id:'unrelated-link',partyId:'unrelated-party',recipient:'ORB-U-23456789'});
 await page.getByRole('button',{name:'Test seller',exact:true}).click();
 const linkPanel=page.locator('.master-party-link');
 await expect(linkPanel.getByText('ORB-U-ABCDEFGH',{exact:true})).toBeVisible();
 await expect(linkPanel.getByText('ORB-U-23456789',{exact:true})).toHaveCount(0);
 await linkPanel.getByRole('button',{name:'Remove link',exact:true}).click();
 const confirmation=linkPanel.getByRole('alertdialog');
 await expect(confirmation).toBeVisible();
 expect(revocations).toEqual([]);
 await confirmation.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(confirmation).toHaveCount(0);
 await expect(linkPanel.getByText('Pending acceptance',{exact:true})).toBeVisible();
 expect(revocations).toEqual([]);
 await linkPanel.getByRole('button',{name:'Remove link',exact:true}).click();
 await confirmation.getByRole('button',{name:'Remove link',exact:true}).click();
 await expect(linkPanel.getByLabel('Customer Orbis ID')).toBeEnabled();
 await expect(linkPanel.getByLabel('Customer Orbis ID')).toHaveValue('');
 expect(revocations).toEqual([{action:'revoke',id:sellerLink.id}]);
 expect(shares[1].status).toBe('pending');
 await page.getByRole('button',{name:'Close',exact:true}).click();
 await page.getByRole('button',{name:'Test seller',exact:true}).click();
 await expect(linkPanel.getByLabel('Customer Orbis ID')).toBeEnabled();
 await expect(linkPanel.getByText('ORB-U-ABCDEFGH',{exact:true})).toHaveCount(0);
 expect(revocations).toHaveLength(1);
 await page.getByRole('button',{name:'Close',exact:true}).click();
 await verifyDailyTransactions(page,fixture);
});

// Capture HTTP status and body on the response event, not after navigation.
// Correlate with the *new document's* epoch and exact organization rather than
// racing CDP loader events against separate Playwright request events.
type WorkspaceRead = {organizationId:string;startedAt:number;order:number;pending:boolean;httpStatus?:number;organization?:{id:string;name:string};error?:string}
// The fixture fixes Date for accounting. Read the real document epoch from
// Chromium's isolated execution world, unaffected by Playwright's page clock.
async function nativeDocumentOrigin(page:Page){
 const session=await page.context().newCDPSession(page);
 try{
  const {frameTree}=await session.send('Page.getFrameTree');
  const {executionContextId}=await session.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName:'oqe-document-epoch'});
  const {result}=await session.send('Runtime.evaluate',{expression:'performance.timeOrigin',contextId:executionContextId,returnByValue:true});
  if(typeof result.value!=='number'||!Number.isFinite(result.value)||result.value<=0)throw Error('WORKSPACE_NATIVE_DOCUMENT_ORIGIN_INVALID');
  return result.value;
 }finally{await session.detach();}
}
async function expectRestoredLottery(page:Page,organizationId:string,open:()=>Promise<unknown>,newDocument=false){
 const reads:WorkspaceRead[]=[];
 const issued=new WeakMap<Request,WorkspaceRead>();
 const previousOrigin=newDocument?await nativeDocumentOrigin(page):0;
 const onRequest=(request:Request)=>{
  if(request.method()!=='POST'||request.url()!=='https://data.example.test/khata'||request.serviceWorker()||request.frame()!==page.mainFrame())return;
  const body=request.postDataJSON();
  if(body.operation!=='lottery'||body.input?.method!=='getWorkspace'||body.input?.payload?.organizationId!==organizationId)return;
  const record:WorkspaceRead={organizationId,startedAt:request.timing().startTime,order:reads.length,pending:true};
  issued.set(request,record);reads.push(record);
 };
 const onResponse=(response:Response)=>{
  const request=response.request(),record=issued.get(request);
  if(!record)return;
  record.startedAt=request.timing().startTime;record.httpStatus=response.status();
  // Preserve unsuccessful actual responses; a newer pending/error read must
  // not be hidden by a previous successful one.
  void response.json().then(result=>{record.organization=result.data?.organization;record.pending=false;},
    ()=>{record.error='WORKSPACE_RESPONSE_BODY_UNAVAILABLE';record.pending=false;});
 };
 const onFailed=(request:Request)=>{
  const record=issued.get(request);if(!record)return;
  record.startedAt=request.timing().startTime;record.error='WORKSPACE_REQUEST_FAILED';record.pending=false;
 };
 page.on('request',onRequest);page.on('response',onResponse);page.on('requestfailed',onFailed);
 try{
  await open();
  const origin=newDocument?await nativeDocumentOrigin(page):0;
  if(newDocument)expect(origin).toBeGreaterThan(previousOrigin);
  // Preserve the earlier response deadline, 5s UI assertion and enclosing 90s journey.
  await expect.poll(()=>currentWorkspaceRead(reads,organizationId,origin),{timeout:30_000,
    message:'Actual workspace response for the current document and organization'}).not.toBeNull();
  const matched=currentWorkspaceRead(reads,organizationId,origin) as WorkspaceRead;
  expect(matched.httpStatus).toBe(200);
  expect(matched.error).toBeUndefined();
  expect(matched.organization).toMatchObject({id:organizationId,name:'Independent lottery'});
  await expect(page.getByLabel('Accounting organization')).toContainText('Independent lottery');
  await expect(page.getByLabel('Accounting organization')).toHaveValue(organizationId);
 }finally{
  page.off('request',onRequest);page.off('response',onResponse);page.off('requestfailed',onFailed);
 }
}

async function openSeededLottery(page:Page,organizationId:string){
 await page.goto('/');
 await expectRestoredLottery(page,organizationId,()=>page.locator('[data-workspace-card="lottery"] button.module').click());
}

async function postedLotteryFixture(page:Page,baseURL:string|undefined){
 const fixture=await lotteryBrowserFixture(page,baseURL);
 const {seed}=fixture;
 const {id:organizationId}=await seed('createOrganization',{name:'Independent lottery'});
 const seller=await seed('createParty',{organizationId,name:'Test seller',partyType:'SELLER',ticketRatePaise:'1000',
  openingBalancePaise:'50000',openingBalanceDate:'2026-10-20'});
 const stockist=await seed('createParty',{organizationId,name:'Test stockist',partyType:'STOCKIST',ticketRatePaise:'900',
  openingBalancePaise:'25000',openingBalanceDate:'2026-10-29'});
 const occurredAt='2026-10-30';
 await seed('saveDailyStockistEntry',{organizationId,partyId:stockist.id,occurredAt,purchaseQuantity:'100',commissionPaise:'4000'});
 await seed('finalizeDailySellerEntry',{organizationId,partyId:seller.id,occurredAt,dispatchQuantity:'100',
  morningReturnQuantity:'5',dayReturnQuantity:'10',eveningReturnQuantity:'5',commissionPaise:'4000',expectedStatus:'NEW',expectedVersion:0});
 for(const [totalAmountPaise,methodSplit] of [
  ['17000',{cashPaise:'10000',bankPaise:'5000',pwtPaise:'2000'}],
  ['3000',{cashPaise:'3000'}],
 ] as const)await seed('recordPayment',{organizationId,partyId:seller.id,occurredAt,direction:'RECEIPT',totalAmountPaise,methodSplit});
 await openSeededLottery(page,organizationId);
 return fixture;
}

test('lottery saves daily formulas, retries split receipt and restores after reload',async({page,baseURL})=>{
 test.setTimeout(90000);
 const fixture=await lotteryBrowserFixture(page,baseURL);
 const {seed}=fixture;
 const {id:organizationId}=await seed('createOrganization',{name:'Independent lottery'});
 await seed('createParty',{organizationId,name:'Test seller',partyType:'SELLER',ticketRatePaise:'1000',openingBalancePaise:'50000',openingBalanceDate:'2026-10-20'});
 await seed('createParty',{organizationId,name:'Test stockist',partyType:'STOCKIST',ticketRatePaise:'900',openingBalancePaise:'25000',openingBalanceDate:'2026-10-29'});
 await openSeededLottery(page,organizationId);
 await verifyDailyTransactions(page,fixture);
 // Reconcile the UI against receipts just entered, without replacing the book.
 await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Dashboard',exact:true}).click();
 await page.getByLabel('Dashboard period').getByRole('button',{name:'Today',exact:true}).click();
 await page.getByRole('button',{name:/^Cash.*₹200\.00/}).click();
 await expect(page.getByRole('region',{name:'Money details'}).getByRole('button',{name:/^Cash.*₹130\.00/})).toBeVisible();
});

async function verifyDailyTransactions(page:Page,fixture:Awaited<ReturnType<typeof lotteryBrowserFixture>>){
 const {customer,methods,readState,failNext}=fixture;
 const organizationId=await page.getByLabel('Accounting organization').inputValue();
 const tabs=page.getByLabel('Accounting workspace sections');
 await tabs.getByRole('button',{name:'Daily entry',exact:true}).click();await page.getByRole('button',{name:'Stockist Purchase',exact:true}).click();
 await page.getByLabel('Test stockist purchase', {exact:true}).fill('100');await page.getByLabel('Test stockist commission amount').fill('40');await page.getByRole('button',{name:'Save table',exact:true}).click();
 await expect.poll(()=>methods.filter(m=>m==='saveDailyStockistEntry').length).toBeGreaterThan(0);
 await page.getByRole('button',{name:'Seller Sale',exact:true}).click();
 await page.getByLabel('Test seller dispatch',{exact:true}).fill('100');await page.getByLabel('Test seller morning return',{exact:true}).fill('5');await page.getByLabel('Test seller day return',{exact:true}).fill('10');await page.getByLabel('Test seller evening return',{exact:true}).fill('5');await page.getByLabel('Test seller commission amount').fill('40');
 expect(methods.filter(m=>m==='createDailySellerDraft')).toHaveLength(0);
 expect(methods.filter(m=>m==='finalizeDailySellerEntry')).toHaveLength(0);
 const finalized=page.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON()?.input?.method==='finalizeDailySellerEntry');
 await page.getByRole('button',{name:'Save row',exact:true}).click();
 expect((await (await finalized).json()).data.sale).toMatchObject({status:'POSTED',netPayablePaise:'76080'});
 await page.screenshot({path:test.info().outputPath('lottery-daily.png'),fullPage:true,animations:'disabled',scale:'css'});
 await page.getByLabel('Receipt Cash',{exact:true}).fill('100');await page.getByLabel('Receipt Bank',{exact:true}).fill('50');await page.getByLabel('Receipt PWD',{exact:true}).fill('20');failNext();await expect(page.getByRole('button',{name:'Save receipt',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Save row',exact:true}).click();await expect(page.getByRole('region',{name:'Daily seller entry'}).getByRole('alert')).toBeVisible();await expect(page.getByLabel('Receipt Cash')).toHaveValue('100');expect(methods.filter(m=>m==='recordPayment')).toHaveLength(1);
 const retriedReceipt=page.waitForResponse(response=>response.request().method()==='POST'&&response.request().postDataJSON()?.input?.method==='recordPayment');
 await page.getByRole('button',{name:'Save row',exact:true}).click();
 expect((await (await retriedReceipt).json()).data.payment.totalAmountPaise).toBe('17000');
 await expect(page.getByLabel('Receipt Cash')).toHaveValue('',{timeout:12_000});await expect(page.getByText('₹1,090.80',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/Table view/}).click();await expect(page.getByLabel('Test seller receipt')).toBeVisible();
 await tabs.getByRole('button',{name:'Payment',exact:true}).click();await expect(page.getByLabel('Payment UPI')).toHaveCount(0);await page.getByLabel('Payment Cash',{exact:true}).fill('30');
 const refresh=page.getByRole('button',{name:'Refresh accounting workspace',exact:true});await expect(refresh).toBeEnabled();
 const refreshed=page.waitForResponse(response=>response.request().method()==='POST'&&response.request().postDataJSON()?.input?.method==='getWorkspace');
 await refresh.click();await refreshed;await expect(refresh).toBeEnabled();
 await expect(page.getByLabel('Payment Cash',{exact:true})).toHaveValue('30');
 await page.getByLabel('Payment account type',{exact:true}).selectOption('STOCKIST');
 await expect(page.getByLabel('Payment Cash',{exact:true})).toHaveValue('');
 await page.getByLabel('Payment account type',{exact:true}).selectOption('SELLER');
 await page.getByLabel('Payment Cash',{exact:true}).fill('30');
 const confirmed=page.waitForResponse(response=>{if(response.request().method()!=='POST')return false;const body=response.request().postDataJSON();return body?.operation==='lottery'&&body.input?.method==='recordPayment'&&body.input.payload?.totalAmountPaise==='3000';});
 await page.getByRole('button',{name:/^Receive/}).click();
 const receipt=await confirmed;expect(receipt.ok()).toBe(true);expect((await receipt.json()).data.payment.totalAmountPaise).toBe('3000');
 await expect(page.getByLabel('Payment Cash',{exact:true})).toHaveValue('');
 expect(methods.filter(m=>m==='recordPayment')).toHaveLength(3);
 await expectRestoredLottery(page,organizationId,()=>page.reload({waitUntil:'commit'}),true);
 await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Daily entry',exact:true}).click();await expect(page.getByLabel('Test seller dispatch',{exact:true})).toHaveValue('100');
 const result=await runLottery(readState(),{method:'getWorkspace',payload:{organizationId:(await runLottery(readState(),{method:'listOrganizations',payload:{}},customer.orbisIdentityId)).result[0].id}},customer.orbisIdentityId,()=>new Date('2026-10-30T10:00:00Z'));
 expect(result.result.draftSales).toHaveLength(0);expect(result.result.sales[0]).toMatchObject({grossSalesPaise:'80000',tdsPaise:'80',netPayablePaise:'76080'});expect(result.result.payments).toHaveLength(2);expect(result.result.payments.some((p:any)=>p.methodSplit.pwtPaise==='2000'&&p.methodSplit.cashPaise==='10000'&&p.methodSplit.bankPaise==='5000')).toBe(true);expect(result.result.summary.methodBalances).toMatchObject({cashPaise:'13000',bankPaise:'5000',pwtPaise:'2000'});expect(result.result.parties.find((p:any)=>p.name==='Test seller').openingBalancePaise).toBe('50000');
}

test('lottery dashboard payment layout and exact dated receivables',async({page,baseURL})=>{
 test.setTimeout(90000);
 await postedLotteryFixture(page,baseURL);
 const guide=page.getByRole('complementary',{name:'Lottery accounts guide',exact:true});
 await page.getByLabel('More options',{exact:true}).click();
 await page.getByRole('button',{name:'Help & Tutorials',exact:true}).click();
 const tutorialSwitch=page.getByRole('switch',{name:'Tutorials'});
 await tutorialSwitch.check();
 await page.getByRole('button',{name:'Lottery accounts guide',exact:true}).click();
 await expect(guide).toBeVisible();
 await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Payment',exact:true}).click();
 await reviewPaymentLayout(page);
 await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Dashboard',exact:true}).click();
 await expect(page.locator('.orbis-public-money-panel')).toHaveCount(0);
 await reviewReceivable(page);
});

test('lottery responsive menus language appearance and sticky header',async({page,baseURL})=>{
 test.setTimeout(90000);
 await postedLotteryFixture(page,baseURL);
 const header=page.locator('header.module-heading');
 const originalViewport=page.viewportSize()!;
 for(const width of [320,360,originalViewport.width]){
  await page.setViewportSize({width,height:originalViewport.height});
  const menuButton=header.getByLabel('More options');const modules=header.locator('.module-picker summary');
  expect((await menuButton.boundingBox())!.x).toBeLessThan((await modules.boundingBox())!.x);
  await modules.click();const moduleNav=header.getByRole('navigation',{name:'Choose module'});await expect(moduleNav).toBeVisible();
  const moduleBox=(await moduleNav.boundingBox())!;expect(moduleBox.x).toBeGreaterThanOrEqual(0);expect(moduleBox.x+moduleBox.width).toBeLessThanOrEqual(width);
  await page.screenshot({path:test.info().outputPath(`lottery-modules-${width}.png`)});await modules.click();
  await menuButton.click();await header.getByText('Settings',{exact:true}).click();
  const panel=header.locator('.workspace-menu-panel');const panelBox=(await panel.boundingBox())!;expect(panelBox.x).toBeGreaterThanOrEqual(0);expect(panelBox.x+panelBox.width).toBeLessThanOrEqual(width);
  const settings=header.locator('.workspace-settings>summary');expect((await settings.boundingBox())!.height).toBeLessThan(48);
  expect(await settings.evaluate(el=>getComputedStyle(el).listStyleType)).toBe('none');await expect(header.getByRole('button',{name:'Account & profile',exact:true})).toHaveCount(0);await expect(header.getByRole('combobox')).toBeVisible();await expect(header.getByRole('button',{name:'Appearance',exact:true})).toBeVisible();
  await page.screenshot({path:test.info().outputPath(`lottery-settings-${width}.png`)});
  await expect(settings).toHaveCSS('background-color','rgb(229, 237, 243)');
  const touchNavigation=await page.evaluate(()=>!matchMedia('(hover: hover)').matches);
  if(touchNavigation){
   await settings.tap();
   await expect(header.getByRole('combobox')).toBeHidden();
   await page.screenshot({path:test.info().outputPath(`lottery-settings-closed-touch-${width}.png`)});
   await expect(settings).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  }else{
   await settings.click();
   await expect(header.getByRole('combobox')).toBeHidden();
   await settings.hover();
   await expect(settings).toHaveCSS('background-color','rgb(229, 237, 243)');
  }
  await menuButton.click();
 }
 await page.setViewportSize(originalViewport);
await expect(header.getByRole('combobox')).toHaveCount(0);await header.getByLabel('More options').click();await header.getByText('Settings',{exact:true}).click();await expect(header.getByRole('combobox')).toBeVisible();
 await header.getByRole('combobox').selectOption('bn');await expect(header.getByRole('heading',{level:1})).toHaveText('ORBIS লটারি');await expect(page.getByRole('button',{name:/^কমিশন/})).toBeVisible();await header.getByRole('combobox').selectOption('en');await header.getByRole('button',{name:'Appearance',exact:true}).click();await page.getByRole('button',{name:'Simple · blue',exact:true}).click();await expect(page.locator('main')).toHaveAttribute('data-theme','blue');await page.getByRole('button',{name:'Glass · green',exact:true}).click();await expect(page.locator('main')).toHaveAttribute('data-theme','glass');await page.getByRole('button',{name:'Back',exact:true}).click();await expect(header).toBeVisible();
 await header.getByLabel('More options').click();await expect(header.getByRole('button',{name:'Help & Tutorials',exact:true})).toBeVisible();await expect(header.getByRole('checkbox',{name:'Tutorial',exact:true})).toHaveCount(0);await header.getByLabel('More options').click();
 // Appearance navigation can remount Lottery while its dashboard data is still loading.
 await expect.poll(()=>page.evaluate(()=>{
  const root=document.scrollingElement;
  return root ? root.scrollHeight-root.clientHeight : 0;
 })).toBeGreaterThan(100);
 await page.evaluate(()=>window.scrollTo({top:document.scrollingElement!.scrollHeight,behavior:'instant'}));
 await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(100);
 expect((await header.boundingBox())!.y).toBeGreaterThanOrEqual(0);expect((await header.boundingBox())!.y).toBeLessThan(40);
 await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(0);await page.screenshot({path:test.info().outputPath('lottery-home.png')});
});

test('lottery dashboard money detail and period labels preserve posted balances',async({page,baseURL})=>{
 test.setTimeout(90000);
 await postedLotteryFixture(page,baseURL);
 const header=page.locator('header.module-heading');
 await page.getByLabel('Dashboard period').getByRole('button',{name:'Today',exact:true}).click();
 // Combined money: cash 100 + 30, bank 50, PWD 20 = 200; the cash ledger remains 130.
 const combinedMoney=page.getByRole('button',{name:/^Cash.*₹200.00/});
 await expect(combinedMoney).toBeVisible();
 await combinedMoney.click();await page.getByRole('button',{name:/^Cash.*₹130.00/}).click();await expect(page.getByRole('table').getByText('Test seller',{exact:true})).toHaveCount(2);
 await expect(page.getByRole('table').getByText('₹130.00',{exact:true}).last()).toBeVisible();
 await page.evaluate(()=>window.scrollTo({top:document.scrollingElement!.scrollHeight,behavior:'instant'}));expect((await header.boundingBox())!.y).toBeGreaterThanOrEqual(0);expect((await header.boundingBox())!.y).toBeLessThan(40);
 await page.screenshot({path:test.info().outputPath('lottery-cash.png'),fullPage:true});
 const moneyDetails=page.getByRole('region',{name:'Money details'});
 const moneyBack=moneyDetails.getByRole('button',{name:/Back/});
 await moneyBack.click();
 await expect(moneyDetails.getByRole('button',{name:/^Cash.*₹130.00/})).toBeVisible();
 await moneyBack.click();
 await expect(moneyDetails).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toHaveCount(0);const periods=page.getByLabel('Dashboard period');expect((await periods.boundingBox())!.height).toBeLessThan(65);await expect(periods.getByRole('button',{name:'3 Days',exact:true})).toHaveCount(0);
 const dashboardViewport = page.viewportSize()!;
 await page.setViewportSize({width:320,height:640});
 await page.evaluate(()=>document.fonts.ready);
 const assertPeriodLabelsFit = async () => {
  const labels = await periods.getByRole('button').evaluateAll(buttons=>buttons.map(button=>{
   const range=document.createRange();range.selectNodeContents(button);
   const label=range.getBoundingClientRect(), bounds=button.getBoundingClientRect();
   return {name:button.textContent,inside:label.left>=bounds.left&&label.right<=bounds.right};
  }));
  expect(labels).toHaveLength(5);
  expect(labels.filter(label=>!label.inside)).toEqual([]);
  expect(await periods.evaluate(bar=>bar.scrollWidth<=bar.clientWidth)).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 };
 await assertPeriodLabelsFit();
 const largerPeriodText = await page.addStyleTag({content:'.lottery-period-bar .lottery-dashboard-periods button{font-size:20px}'});
 try { await assertPeriodLabelsFit(); }
 finally { await largerPeriodText.evaluate(style=>style.remove()); }
 await page.screenshot({path:test.info().outputPath('lottery-period-320.png'),scale:'css',animations:'disabled',caret:'hide'});
 await page.setViewportSize(dashboardViewport);
});

test('lottery commission periods and seller ledger reconcile the posted book',async({page,baseURL})=>{
 test.setTimeout(90000);
 await postedLotteryFixture(page,baseURL);
 const periods=page.getByLabel('Dashboard period');
 await periods.getByRole('button',{name:'Yesterday',exact:true}).click();await page.getByRole('button',{name:/^Commission/}).click();await expect(page.getByLabel('Commission statement').getByRole('button',{name:'2026-10-29',exact:true})).toBeVisible();await page.getByRole('button',{name:/Back/}).click();
 await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Masters',exact:true}).click();await addParty(page,'Seller','Missing seller','10');await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Dashboard',exact:true}).click();
 await page.getByLabel('Dashboard period').getByRole('button',{name:'This week',exact:true}).click();await page.getByRole('button',{name:/^Commission/}).click();const commission=page.getByLabel('Commission statement');await expect(commission.getByRole('button',{name:'2026-10-26',exact:true})).toBeVisible();await expect(commission.getByRole('button',{name:'2026-11-01',exact:true})).toBeVisible();
 await commission.getByLabel('2026-10-30 seller commission').click();await expect(commission.getByText('Not entered')).toBeVisible();await expect(commission.getByRole('button',{name:'Missing seller',exact:true})).toBeVisible();await page.screenshot({path:test.info().outputPath('lottery-commission.png'),fullPage:true});await commission.getByRole('button',{name:'Test seller',exact:true}).click();await expect(page.getByLabel('Test seller commission amount')).toHaveValue(/^40(?:\.00)?$/);
 await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Dashboard',exact:true}).click();await page.getByRole('button',{name:/^Commission/}).click();await page.getByLabel('2026-10-30 stockist commission').click();await page.getByRole('button',{name:'Test stockist',exact:true}).click();await expect(page.getByLabel('Test stockist commission amount')).toHaveValue(/^40(?:\.00)?$/);
 await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Ledger',exact:true}).click();await page.getByLabel('Ledger Book',{exact:true}).focus();expect(await page.getByLabel('Ledger Book',{exact:true}).evaluate(el=>getComputedStyle(el).boxShadow)).toBe('none');await page.screenshot({path:test.info().outputPath('lottery-ledger.png'),fullPage:true});
 const book = page.getByLabel('Ledger Book',{exact:true});
 const priorBook = await book.inputValue();
 await book.selectOption('sale');
 await page.getByLabel('Ledger type').selectOption('seller');
 const sellerBook = page.getByLabel('Ledger Party');
 const saleSummary = page.getByRole('region', { name:'Ledger period summary' });
 await sellerBook.selectOption({label:'Test seller'});
 await expect(saleSummary).toContainText('₹800.00');
 await expect(saleSummary).toContainText('₹760.80');
 await expect(page.getByRole('table').getByText('80 tickets',{exact:true})).toBeVisible();
 const salesTable = page.getByRole('table').filter({has: page.getByText('80 tickets',{exact:true})});
 await expect(salesTable.getByRole('columnheader',{name:'Gross',exact:true})).toBeVisible();
 await expect(salesTable.getByRole('columnheader',{name:'Net bill',exact:true})).toBeVisible();
 await expect(salesTable.getByRole('columnheader',{name:'Tickets',exact:true})).toBeVisible();
 await expect(salesTable.getByRole('columnheader',{name:/Paid|Balance/})).toHaveCount(0);
 await sellerBook.selectOption({label:'Missing seller'});
 await expect(saleSummary).toHaveText(/Tickets0Gross₹0\.00Net bills₹0\.00/);
 await book.selectOption(priorBook);
});

test('lottery TDS payment settings tutorial and module navigation retain the account',async({page,baseURL})=>{
 test.setTimeout(90000);
 await postedLotteryFixture(page,baseURL);
 const organizationId=await page.getByLabel('Accounting organization').inputValue();
 const header=page.locator('header.module-heading');
 const guide=page.getByRole('complementary',{name:'Lottery accounts guide',exact:true});
 await header.getByLabel('More options').click();
 await header.getByRole('button',{name:'Help & Tutorials',exact:true}).click();
 const tutorialSwitch=page.getByRole('switch',{name:'Tutorials'});
 await tutorialSwitch.check();
 await page.getByRole('button',{name:'Back',exact:true}).click();
 await header.getByLabel('More options').click();await header.getByRole('button',{name:'TDS',exact:true}).click();const tdsSettings=page.getByRole('region',{name:'TDS settings',exact:true});await expect(tdsSettings).toBeVisible();await tdsSettings.getByLabel('TDS percentage').fill('3');await tdsSettings.getByLabel('TDS effective from').fill('2026-11-01');await tdsSettings.getByRole('button',{name:'Save',exact:true}).click();await expect(tdsSettings.getByRole('status')).toHaveText('Saved');await expect(tdsSettings.getByRole('cell',{name:'2026-11-01',exact:true})).toBeVisible();await tdsSettings.getByRole('button',{name:/Back/}).click();
 await header.getByLabel('More options').click();await header.getByRole('button',{name:'Payment methods',exact:true}).click();const methodsSettings=page.getByRole('region',{name:'Payment settings',exact:true});await methodsSettings.getByLabel('Bank folders').fill('GPay\nPhonePe');await methodsSettings.getByRole('button',{name:'Save',exact:true}).click();await expect(methodsSettings.getByRole('status')).toHaveText('Saved');await methodsSettings.getByRole('button',{name:/Back/}).click();
 await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Payment',exact:true}).click();await expect(page.getByLabel('Payment UPI',{exact:true})).toHaveCount(0);await expect(page.getByLabel('Payment Cheque',{exact:true})).toHaveCount(0);await page.getByLabel('Bank folder').selectOption('GPay');
 await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Daily entry',exact:true}).click();await page.getByRole('button',{name:'Seller Sale',exact:true}).click();await expect(page.getByText(/Rate comes from the seller profile/)).toBeHidden();await expect(page.getByLabel('Global TDS percentage')).toHaveCount(0);await expect(guide).toHaveCount(0);await page.screenshot({path:test.info().outputPath('lottery-simple-entry.png')});
 await header.getByLabel('More options').click();await header.getByRole('button',{name:'Help & Tutorials',exact:true}).click();
 await expect(tutorialSwitch).toBeChecked();
 await tutorialSwitch.uncheck();
 await expect(page.getByRole('button',{name:'Lottery accounts guide',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Back',exact:true}).click();
 await expect(header).toBeVisible();
 await expect(guide).toHaveCount(0);
 await page.locator('.module-picker summary').click();await page.getByRole('navigation',{name:'Choose module'}).getByRole('button',{name:/Khata/}).click();await expect(page.getByRole('region',{name:'Khata Boi',exact:true})).toBeVisible();await page.locator('.module-picker summary').click();await expectRestoredLottery(page,organizationId,()=>page.getByRole('navigation',{name:'Choose module'}).getByRole('button',{name:/^Lottery$/}).click());
 await header.getByLabel('More options').click();await header.getByRole('button',{name:'Appearance',exact:true}).click();await page.getByRole('button',{name:'New · blue'}).click();await page.getByRole('button',{name:'Back',exact:true}).click();await expect(header).toBeVisible();await expect(page.locator('main.phone')).toHaveAttribute('data-theme','smart');await page.screenshot({path:test.info().outputPath('new-blue-lottery.png'),fullPage:true});await header.getByLabel('More options').click();await header.getByRole('button',{name:'Main home',exact:true}).click();await expect(page.getByRole('button',{name:/Khata Boi.*Open/})).toBeVisible();await expectRestoredLottery(page,organizationId,()=>page.locator('[data-workspace-card="lottery"] button.module').click());
 expect(await page.locator('.lottery-module').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
});

test('lottery inactive stockist statement and reactivation preserve the same account',async({page,baseURL})=>{
 test.setTimeout(90000);
 const {methods}=await postedLotteryFixture(page,baseURL);
 const header=page.locator('header.module-heading');
 // Match the original review journey's smart theme for archive geometry.
 await header.getByLabel('More options').click();
 await header.getByRole('button',{name:'Appearance',exact:true}).click();
 await page.getByRole('button',{name:'New · blue'}).click();
 await page.getByRole('button',{name:'Back',exact:true}).click();
 await expect(page.locator('main.phone')).toHaveAttribute('data-theme','smart');
 await expect(page.getByLabel('Accounting organization')).toContainText('Independent lottery');
 // Archive an existing stockist, verify live entry filtering, then restore the same account.
 const sections=page.getByLabel('Accounting workspace sections');
 await sections.getByRole('button',{name:'Masters',exact:true}).click();
 await page.getByRole('button',{name:'Stockist',exact:true}).click();
 await page.getByRole('button',{name:'Test stockist',exact:true}).click();
 page.once('dialog', dialog => dialog.dismiss());
 await page.getByRole('button',{name:'Deactivate',exact:true}).click();
 await expect(page.getByLabel('Party name')).toHaveValue('Test stockist');
 expect(methods.filter(method=>method==='setPartyActive')).toHaveLength(0);
 page.once('dialog', dialog => dialog.accept());
 await page.getByRole('button',{name:'Deactivate',exact:true}).click();
 await expect(page.getByRole('button',{name:'Test stockist',exact:true})).toHaveCount(0);
 await sections.getByRole('button',{name:'Daily entry',exact:true}).click();
 await page.getByRole('button',{name:'Stockist Purchase',exact:true}).click();
 await expect(page.getByLabel('Test stockist purchase',{exact:true})).toHaveCount(0);
 await header.getByLabel('More options').click();
 await header.getByRole('button',{name:'Inactive parties',exact:true}).click();
 const inactive=page.getByRole('dialog',{name:'Inactive parties',exact:true});
 await expect(inactive.getByText('Inactive parties: 1',{exact:true})).toBeVisible();
 if (page.viewportSize()!.width < 500) await page.setViewportSize({width:320,height:page.viewportSize()!.height});
 const actions=inactive.locator('.lottery-inactive-actions').getByRole('button');
 const positions=await Promise.all((await actions.all()).map(button=>button.boundingBox()));
 expect(positions).toHaveLength(3);
 expect(positions.map(position=>position?.y)).toEqual(Array(3).fill(positions[0]?.y));
 expect(await inactive.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await expect(inactive.getByRole('button',{name:'Test stockist',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.getByLabel('Search by name').fill('absent');
 await expect(page.getByText('No parties found.',{exact:true})).toBeVisible();
 await page.getByLabel('Search by name').fill('stockist');
 await page.getByRole('button',{name:'View statement',exact:true}).click();
 const history=page.getByRole('dialog',{name:'Test stockist',exact:true});
 await expect(history.locator('tbody tr').filter({hasText:'30 Oct 2026'})).toContainText('₹860.80');
 await expect(history.getByText(/Records available: 29 Oct 2026.*30 Oct 2026/)).toBeVisible();
 await expect(history.getByRole('button',{name:'7 days'})).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath('inactive-party-statement.png')});
 await history.getByRole('button',{name:'Close',exact:true}).click();
 await expect(history).toHaveCount(0);
 await expect(inactive).toBeVisible();
 page.once('dialog', dialog => dialog.accept());
 await page.getByRole('button',{name:'Reactivate',exact:true}).click();
 await expect(page.getByText('Inactive parties: 0',{exact:true})).toBeVisible();
 await inactive.getByRole('button',{name:'Back',exact:true}).click();
 await expect(page.getByLabel('Test stockist purchase',{exact:true})).toHaveValue('100');
 expect(methods.filter(method=>method==='setPartyActive')).toHaveLength(2);

});

test('lottery negative stock permits explicit grid and table saves then reconciles', async ({page,baseURL}) => {
 test.setTimeout(90000);
 const fixture=await lotteryBrowserFixture(page,baseURL);
 const {id:organizationId}=await fixture.seed('createOrganization',{name:'Independent lottery'});
 await fixture.seed('createParty',{organizationId,name:'First seller',partyType:'SELLER',ticketRatePaise:'1000'});
 await fixture.seed('createParty',{organizationId,name:'Second seller',partyType:'SELLER',ticketRatePaise:'1000'});
 await fixture.seed('createParty',{organizationId,name:'Third seller',partyType:'SELLER',ticketRatePaise:'1000'});
 await fixture.seed('createParty',{organizationId,name:'Test stockist',partyType:'STOCKIST',ticketRatePaise:'900'});
 await openSeededLottery(page,organizationId);
 await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Daily entry',exact:true}).click();
 const first=page.getByLabel('First seller dispatch',{exact:true});
 const grid=page.getByRole('region',{name:'Seller grid',exact:true});
 const gridSave=page.getByRole('button',{name:'Save row',exact:true});
 const receipt=page.getByRole('region',{name:'First seller receipt',exact:true});
 await expect(grid.getByRole('button',{name:'Save row',exact:true})).toHaveCount(1);
 await expect(grid.getByRole('region',{name:'First seller receipt',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:/^Save (row|table|receipt)$/})).toHaveCount(1);
 const gridSaveBox=await gridSave.boundingBox(),receiptBox=await receipt.boundingBox();
 expect(gridSaveBox).not.toBeNull();expect(receiptBox).not.toBeNull();
 expect(gridSaveBox!.y+gridSaveBox!.height).toBeLessThanOrEqual(receiptBox!.y);
 await first.fill('10');await first.press('Enter');await first.blur();
 expect(fixture.methods.filter(x=>x==='finalizeDailySellerEntry')).toHaveLength(0);
 await page.getByRole('button',{name:'Save row',exact:true}).click();
 await expect(page.getByText('Current recorded stock: -10 tickets. Entries can still be saved. Reconcile stockist purchases and returns.')).toBeVisible();
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.screenshot({path:test.info().outputPath('seller-grid.png'),fullPage:true,animations:'disabled',scale:'css'});
 await page.getByRole('button',{name:'Table view',exact:true}).click();
 const table=page.getByRole('table');
 const tableSave=page.getByRole('button',{name:'Save table',exact:true});
 const receiptParty=page.getByLabel('Receipt party',{exact:true});
 await expect(page.getByRole('button',{name:/^Save (row|table|receipt)$/})).toHaveCount(1);
 const tableBox=await table.boundingBox(),tableSaveBox=await tableSave.boundingBox(),partyBox=await receiptParty.boundingBox();
 expect(tableBox).not.toBeNull();expect(tableSaveBox).not.toBeNull();expect(partyBox).not.toBeNull();
 expect(tableBox!.y+tableBox!.height).toBeLessThanOrEqual(tableSaveBox!.y);
 expect(tableSaveBox!.y+tableSaveBox!.height).toBeLessThanOrEqual(partyBox!.y);
 const second=page.getByLabel('Second seller dispatch',{exact:true});
 await second.fill('2');await second.press('Enter');await second.blur();
 const third=page.getByLabel('Third seller dispatch',{exact:true});
 await third.fill('3');await third.press('Enter');await third.blur();
 expect(fixture.methods.filter(x=>x==='finalizeDailySellerEntry')).toHaveLength(1);
 const workspaceReads=fixture.methods.filter(x=>x==='getWorkspace').length;
 const saveStarted=performance.now();
 await page.getByRole('button',{name:'Save table',exact:true}).click();
 await expect(page.getByText('Saved 2 seller entries.')).toBeVisible();
 expect(fixture.methods.filter(x=>x==='getWorkspace').length-workspaceReads).toBe(1);
 console.log('SELLER_TABLE_BROWSER_TIMING',JSON.stringify({rows:2,reads:1,elapsedMs:Math.round(performance.now()-saveStarted)}));
 await expect(page.getByText('Current recorded stock: -15 tickets. Entries can still be saved. Reconcile stockist purchases and returns.')).toBeVisible();
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.screenshot({path:test.info().outputPath('seller-table.png'),fullPage:true,animations:'disabled',scale:'css'});
 expect(fixture.methods.filter(x=>x==='finalizeDailySellerEntry')).toHaveLength(3);
 await page.getByRole('button',{name:'Stockist Purchase',exact:true}).click();
 const stock=page.getByLabel('Test stockist purchase',{exact:true});
 await stock.fill('20');await stock.press('Enter');await stock.blur();
 expect(fixture.methods.filter(x=>x==='saveDailyStockistEntry')).toHaveLength(0);
 await page.getByRole('button',{name:'Save table',exact:true}).click();
 await expect(page.getByText(/Current recorded stock:/)).toHaveCount(0);
 const {result:book}=await runLottery(fixture.readState(),{method:'getWorkspace',payload:{organizationId}},fixture.customer.orbisIdentityId,()=>new Date('2026-10-30T10:00:00Z'));
 expect(book.summary).toMatchObject({stock:{closing:'5'},netPayablePaise:'15000'});
 expect(book.summary.anomalies).not.toContain('NEGATIVE_STOCK_BALANCE');
 expect(book.sales).toHaveLength(3);
 expect(book.draftSales).toHaveLength(0);
 await expectRestoredLottery(page,organizationId,()=>page.reload({waitUntil:'commit'}),true);
 await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Daily entry',exact:true}).click();
 await expect(page.getByText(/Current recorded stock:/)).toHaveCount(0);
});

test('lottery opening advance and payment channels preserve existing postings and exact detail navigation', async ({page,baseURL})=>{
 test.setTimeout(90000);
 const fixture=await postedLotteryFixture(page,baseURL);
 const organizationId=await page.getByLabel('Accounting organization').inputValue();
 const before=await fixture.seed('getWorkspace',{organizationId});
 const sections=page.getByLabel('Accounting workspace sections');
 await sections.getByRole('button',{name:'Masters',exact:true}).click();
 await page.getByRole('button',{name:'Stockist',exact:true}).click();
 await page.getByRole('button',{name:'+ Add Stockist',exact:true}).click();
 await page.getByLabel('Party name').fill('Advance stockist fixture');
 await page.getByLabel('Party fixed rate').fill('9');
 await page.getByLabel('Opening balance direction').selectOption('advance');
 await page.getByLabel('Opening balance amount').fill('123.45');
 await page.getByLabel('Opening balance date').fill('2026-10-25');
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect(page.getByLabel('Party name')).toHaveCount(0);
 const afterMaster=await fixture.seed('getWorkspace',{organizationId});
 expect(afterMaster.parties.find((party:{name:string})=>party.name==='Advance stockist fixture'))
   .toMatchObject({openingBalancePaise:'-12345',openingBalanceDate:'2026-10-25',partyType:'STOCKIST'});
 const header=page.locator('header.module-heading');
 await header.getByLabel('More options').click();
 await header.getByRole('button',{name:'Payment methods',exact:true}).click();
 const settings=page.getByRole('region',{name:'Payment settings',exact:true});
 await settings.getByLabel('Online / UPI').check();
 await settings.getByLabel('Cheque').check();
 await settings.getByLabel('Bank folders').fill('Test folder');
 await settings.getByRole('button',{name:'Save',exact:true}).click();
 await expect(settings.getByRole('status')).toHaveText('Saved');
 const afterSettings=await fixture.seed('getWorkspace',{organizationId});
 expect(afterSettings.organization.paymentOptions).toMatchObject({upi:true,cheque:true,bankChannels:['Test folder']});
 expect(afterSettings.payments).toEqual(before.payments);
 expect(afterSettings.sales).toEqual(before.sales);
 await settings.getByRole('button',{name:/Back/}).click();
 await sections.getByRole('button',{name:'Dashboard',exact:true}).click();
 await page.getByLabel('Dashboard period').getByRole('button',{name:'Today',exact:true}).click();
 await page.getByRole('button',{name:/^Cash.*₹200\.00/}).click();
 const money=page.getByRole('region',{name:'Money details'});
 await money.getByRole('button',{name:/^Bank.*₹50\.00/}).click();
 const channels=money.getByLabel('Bank channels');
 const back=money.getByRole('button',{name:/Back/});
 await expect(money.locator('.cash-summary')).toContainText('₹50.00');
 for(const channel of ['UPI','Cheque','Test folder']){
   await channels.getByRole('button',{name:new RegExp('^'+channel)}).click();
   await expect(money.getByRole('heading',{name:channel,exact:true})).toBeVisible();
   await expect(money.getByText('No transactions in this period.',{exact:true})).toBeVisible();
   await expect(money.locator('.cash-summary')).toContainText('₹0.00');
   await back.click();
   await expect(channels.getByRole('button',{name:new RegExp('^'+channel)})).toBeVisible();
   await expect(money.locator('.cash-summary')).toContainText('₹50.00');
 }
 await back.click();
 await expect(money.getByRole('button',{name:/^Bank.*₹50\.00/})).toBeVisible();
 await back.click();
 await expect(money).toHaveCount(0);
 await page.getByRole('button',{name:/^Commission/}).click();
 const commission=page.getByLabel('Commission statement');
 await commission.getByRole('button',{name:'2026-10-30',exact:true}).click();
 await expect(commission.getByRole('heading',{name:'Seller commission',exact:true})).toBeVisible();
 await expect(commission.getByRole('row').filter({hasText:'Test seller'})).toContainText('₹40.00');
 await commission.getByRole('button',{name:/Back/}).click();
 await expect(commission.getByRole('button',{name:'2026-10-30',exact:true})).toBeVisible();
 await commission.getByRole('button',{name:/Back/}).click();
 await expect(commission).toHaveCount(0);
});

test('lottery audit history snapshot retry export and commission pagination preserve posted accounting',async({page,baseURL})=>{
 test.setTimeout(90000);
 const fixture=await postedLotteryFixture(page,baseURL);
 const organizationId=await page.getByLabel('Accounting organization').inputValue();
 const before=await fixture.seed('getWorkspace',{organizationId});
 const reads:Record<string,unknown>[]=[];
 const entry=(id:string,json:string,offset=0,complete=true)=>({id,json,offset,complete});
 const audit=entry('audit-payment-first','{"event":"payment","amount":"17000"}');
 const refreshed=entry('audit-payment-refreshed','{"event":"payment","amount":"17000"}');
 const second=entry('audit-payment-second','{"event":"payment","amount":"3000"}');
 const ledger=entry('ledger-payment','{"credit":"3000"}');
 let attempt=0;
 await page.route('https://data.example.test/**',async route=>{
  if(route.request().method()!=='POST')return route.fallback();
  const body=route.request().postDataJSON();
  if(body.operation!=='lottery'||body.input.method!=='getWorkspaceHistory')return route.fallback();
  reads.push(body.input.payload);
  expect(body.input.payload.organizationId).toBe(organizationId);
  expect(body.input.payload.search).toBe('payment');
  attempt++;
  const data=attempt===1?{entries:[audit],next:{revision:'1',ordinal:'2',offset:0}}
   :attempt===2?{lotteryError:'LOTTERY_HISTORY_CHANGED'}
   :attempt===3?{entries:[refreshed],next:{revision:'2',ordinal:'2',offset:0}}
   :attempt===4?{entries:[second],next:null}
   :{entries:[ledger],next:null};
  await route.fulfill({headers:{'access-control-allow-origin':new URL(baseURL!).origin},json:{data}});
 });
 const sections=page.getByLabel('Accounting workspace sections');
 await sections.getByRole('button',{name:'Ledger',exact:true}).click();
 const history=page.locator('details').filter({has:page.getByText('Audit and ledger history',{exact:true})});
 await history.getByText('Audit and ledger history',{exact:true}).click();
 await history.getByLabel('Search history').fill('payment');
 await history.getByRole('button',{name:'Search',exact:true}).click();
 await expect(history.getByText(audit.id,{exact:true})).toBeVisible();
 const row=history.locator('details').filter({hasText:audit.id});
 await row.locator('summary').click();
 await expect(row.locator('pre')).toHaveText(audit.json);
 await history.getByRole('button',{name:'Next page',exact:true}).click();
 await expect(history.getByRole('alert')).toContainText('Records changed');
 await expect(history.getByRole('button',{name:'Next page',exact:true})).toBeDisabled();
 await history.getByRole('button',{name:'Retry',exact:true}).click();
 await expect(history.getByText(refreshed.id,{exact:true})).toBeVisible();
 await expect(history.getByText(audit.id,{exact:true})).toHaveCount(0);
 await history.getByRole('button',{name:'Next page',exact:true}).click();
 await expect(history.getByText(second.id,{exact:true})).toBeVisible();
 await expect(history.getByText(refreshed.id,{exact:true})).toHaveCount(0);
 await expect(history.getByRole('button',{name:'Next page',exact:true})).toHaveCount(0);
 const download=page.waitForEvent('download');
 await history.getByRole('button',{name:'Export this page',exact:true}).click();
 const file=await download;
 expect(file.suggestedFilename()).toBe('lottery-audit-page.json');
 const {readFile}=await import('node:fs/promises');
 expect(JSON.parse(await readFile((await file.path())!,'utf8'))).toEqual({version:1,kind:'audit',entries:[second],next:null});
 await history.getByLabel('History type').selectOption('ledger');
 await expect(history.getByText(second.id,{exact:true})).toHaveCount(0);
 await expect(history.getByRole('button',{name:'Export this page',exact:true})).toHaveCount(0);
 await history.getByRole('button',{name:'Search',exact:true}).click();
 await expect(history.getByText(ledger.id,{exact:true})).toBeVisible();
 expect(reads).toEqual([
  {organizationId,kind:'audit',search:'payment'},
  {organizationId,kind:'audit',search:'payment',revision:'1',ordinal:'2',offset:'0'},
  {organizationId,kind:'audit',search:'payment'},
  {organizationId,kind:'audit',search:'payment',revision:'2',ordinal:'2',offset:'0'},
  {organizationId,kind:'ledger',search:'payment'}
 ]);
 await sections.getByRole('button',{name:'Dashboard',exact:true}).click();
 await page.getByLabel('Dashboard period').getByRole('button',{name:'Custom',exact:true}).click();
 await page.getByLabel('Dashboard from date').fill('2026-09-01');
 await page.getByLabel('Dashboard to date').fill('2026-10-30');
 await page.getByRole('button',{name:/^Commission/}).click();
 const commission=page.getByLabel('Commission statement');
 const previous=commission.getByRole('button',{name:'Previous',exact:true}),next=commission.getByRole('button',{name:'Next',exact:true});
 await expect(commission.locator('tbody tr')).toHaveCount(50);
 await expect(previous).toBeDisabled();
 await expect(commission.getByRole('button',{name:'2026-09-01',exact:true})).toBeVisible();
 await expect(commission.getByRole('button',{name:'2026-10-20',exact:true})).toBeVisible();
 await expect(commission.locator('tfoot')).toContainText('₹40.00');
 await next.click();
 await expect(commission.locator('tbody tr')).toHaveCount(10);
 await expect(commission.getByRole('button',{name:'2026-10-21',exact:true})).toBeVisible();
 await expect(commission.getByRole('button',{name:'2026-10-30',exact:true})).toBeVisible();
 await expect(next).toBeDisabled();
 await expect(commission.locator('tfoot')).toContainText('₹40.00');
 await previous.click();
 await expect(commission.locator('tbody tr')).toHaveCount(50);
 await expect(previous).toBeDisabled();
 await expect(commission.getByRole('button',{name:'2026-09-01',exact:true})).toBeVisible();
 const after=await fixture.seed('getWorkspace',{organizationId});
 expect(after.payments).toEqual(before.payments);
 expect(after.sales).toEqual(before.sales);
 expect(after.stockistEntries).toEqual(before.stockistEntries);
});
