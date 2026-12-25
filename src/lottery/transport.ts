import {requestOwnerBoundLottery} from '../accounting/api';
import {authClient} from '../auth/client';
import {androidLocalFirst} from '../native-local/route';
import {isLotteryRead} from './protocol';
import {workspaceDiagnosticFrom} from './workspace-diagnostic';
import {compactWorkspace} from './workspace-history';
import {validReceiptOperationId} from './receipt-working';
import {notifyLotteryStatement} from '../customer-view/relay/wake';
async function lotteryOwner() {
 if (androidLocalFirst()) return (await import('../native-local/runtime')).nativeLocalActor();
 const session = await authClient?.auth.getSession();
 if (session?.error) throw new Error(session.error.code === 'CUSTOMER_LOGIN_REQUIRED'
  ? 'LOTTERY_LOGIN_REQUIRED' : 'LOTTERY_SESSION_UNAVAILABLE');
 return session?.data.session?.user.id;
}
type Route={method:string;payload:Record<string,unknown>};
function resolveRoute(path:string,init:RequestInit):Route{
 const url=new URL(path,'https://lottery.internal'),suffix=url.pathname.split('/lottery')[1]??'';
 if(init.body&&typeof init.body!=='string')throw new Error('LOTTERY_BODY_INVALID');
 const payload=typeof init.body==='string'?JSON.parse(init.body):Object.fromEntries(url.searchParams);
 const verb=init.method??'GET';
 if (verb === 'GET' && suffix === '/workspace/history') return {method:'getWorkspaceHistory',payload};
 if (verb === 'GET' && suffix === '/workspace' && !androidLocalFirst()) return {method:'getWorkspace',payload:{...payload,view:compactWorkspace}};
 if (verb==='POST' && suffix==='/day-correction') return {method:'correctPartyDay',payload};
 const fixed:Record<string,string>={'GET /organizations':'listOrganizations','GET /workspace':'getWorkspace','POST /organizations':'createOrganization','POST /parties':'createParty','PATCH /settings/tds-rate':'updateOrganizationTdsRate','PATCH /settings/payment-options':'updateOrganizationPreferences','PATCH /settings/user-ledger-storage':'updateUserLedgerStorage','POST /periods':'createPeriod','POST /periods/financial-year':'createFinancialYearPeriod','POST /stock-movements':'recordStockMovement','POST /daily-stockist-entries':'saveDailyStockistEntry','POST /daily-entry-clearances':'clearDailyEntries','POST /sales/preview':'previewSale','POST /sales':'recordSale','POST /daily-seller-drafts':'createDailySellerDraft','POST /seller-finalization':'finalizeDailySellerEntry','POST /seller-bill-receipt':'saveDailySellerWithReceipt','POST /payments':'recordPayment','POST /settlements':'recordSettlement','POST /expenses/categories':'createExpenseCategory','POST /expenses/profiles':'createExpenseProfile','POST /expenses/bills':'recordExpenseBill','POST /expenses/payments':'recordExpensePayment','POST /customer-bills':'recordCustomerBill','GET /summary':'getVerifiedSummary','GET /analyze':'analyzeVerifiedAccounting'};
 const method=fixed[verb+' '+suffix];if(method)return {method,payload};
 return dynamicRoute(suffix,verb,payload);
}
function dynamicMethod(root:string,verb:string,action:string,preview:boolean){
 if(root==='daily-seller-drafts'){
  if(action==='post')return 'postDailySellerDraft';
  return verb==='DELETE'?'deleteDailySellerDraft':'updateDailySellerDraft';
 }
 if(root==='corrections')return 'correctAccountingTransaction';
 return preview?'previewAccountingVoid':'voidAccountingTransaction';
}
function partyRoute(parts: readonly string[], verb: string, payload: Record<string, unknown>): Route {
 const [, id, action] = parts;
 if (action === 'status' && verb === 'PATCH' && parts.length === 3) return {method:'setPartyActive',payload:{...payload,partyId:id}};
 if (action === 'profile') return {method:'updatePartyProfile',payload:{...payload,partyId:id}};
 throw new Error('LOTTERY_ROUTE_NOT_SUPPORTED');
}
function dynamicRoute(path:string,verb:string,payload:Record<string,unknown>):Route{
 const parts=path.split('/').filter(Boolean),[root,id,action]=parts;
 if(root==='parties')return partyRoute(parts,verb,payload);
 if(root==='daily-seller-drafts')return {method:dynamicMethod(root,verb,action,false),payload:{...payload,saleId:id}};
 if(root==='sales'&&action==='correct')return {method:'correctPostedSale',payload:{...payload,saleId:id}};
 if(root==='corrections'||root==='voids')return {method:dynamicMethod(root,verb,action,parts[3]==='preview'),payload:{...payload,entityType:id,entityId:action}};
 if(root==='expenses'&&(id==='categories'||id==='profiles')) {
  let method='updateExpenseProfile';
  if(id==='categories')method=verb==='DELETE'?'deleteExpenseCategory':'updateExpenseCategory';
  return {method,payload:{...payload,[id==='categories'?'categoryId':'profileId']:action}};
 }
 throw new Error('LOTTERY_ROUTE_NOT_SUPPORTED');
}
const responseKey:Record<string,string>={listOrganizations:'organizations',getWorkspace:'workspace',createOrganization:'organization',saveDailyStockistEntry:'entry',previewAccountingVoid:'preview',voidAccountingTransaction:'deletion',correctAccountingTransaction:'correction'};
function lotteryResponse(method:string,result:unknown){
 if(result&&typeof result==='object'&&'lotteryError' in result)return Response.json({error:{code:result.lotteryError,...('currentVersion' in result?{currentVersion:result.currentVersion}:{})}},{status:422});
 const wrapped=responseKey[method];return Response.json(wrapped?{[wrapped]:result}:result??{});
}
function lotteryFailureCode(method: string, error: unknown): string {
 if (error && typeof error === 'object' && 'reason' in error) return String(error.reason);
 if (!(error instanceof Error)) return 'LOTTERY_UNAVAILABLE';
 if (['AUTH_REQUIRED','SELLER_COMBINED_NOT_AVAILABLE'].includes(error.message)) return error.message;
 if (method === 'getWorkspace' &&
  ['KHATA_DATA_RESPONSE_INVALID', 'LOTTERY_WORKSPACE_RESPONSE_INVALID'].includes(error.message)) return error.message;
 if (androidLocalFirst() && /^[A-Z][A-Z0-9_]{2,79}$/u.test(error.message)) return error.message;
 return 'LOTTERY_UNAVAILABLE';
}

async function lotterySession(): Promise<string | Response> {
 try {
  const owner = await lotteryOwner();
  return owner || Response.json({error:{code:'LOTTERY_LOGIN_REQUIRED'}},{status:401});
 }
 catch (error) {
  const login = error instanceof Error && error.message === 'LOTTERY_LOGIN_REQUIRED';
  return Response.json({error:{code:login?'LOTTERY_LOGIN_REQUIRED':'LOTTERY_SESSION_UNAVAILABLE'}},{status:login?401:503});
 }
}

// Ordinary older gateways cannot safely process a combined financial write.
// Only an exact successful read from the current owner/workspace advertises it.
// A new read invalidates the previous capability; never retry as two writes.
let advertisedAtomic: {owner:string;organizationId:string}|undefined;
let workspaceGeneration=0;
let capabilityOwner:string|undefined;
function hasAtomicCapability(result:unknown,organizationId:unknown) {
 if(!result||typeof result!=='object'||typeof organizationId!=='string')return false;
 const value=result as {organization?:{id?:unknown};serviceCapabilities?:{sellerAtomicSaveV1?:unknown}};
 return value.organization?.id===organizationId&&value.serviceCapabilities?.sellerAtomicSaveV1===true;
}
function combinedOrganization(payload:Record<string,unknown>) {
 const bill=payload.bill;
 return bill&&typeof bill==='object'&&'organizationId' in bill?bill.organizationId:undefined;
}
function pendingOperation(key:string,payload:unknown):string {
 const signature=JSON.stringify(payload);
 let pending;
 try { pending=JSON.parse(sessionStorage.getItem(key)??'null'); }
 catch { /* Use a fresh operation if storage is unavailable. */ }
 const operationId=pending?.signature===signature?pending.id:crypto.randomUUID();
 sessionStorage.setItem(key,JSON.stringify({id:operationId,signature}));
 return operationId;
}

function combinedGuard(combined:boolean,generation:number,owner:string,payload:Parameters<typeof combinedOrganization>[0]){
 const allowed=()=>!combined||(generation===workspaceGeneration&&advertisedAtomic?.owner===owner&&advertisedAtomic.organizationId===combinedOrganization(payload));
 const beforeDispatch=()=>{if(!allowed())throw new Error('SELLER_COMBINED_NOT_AVAILABLE');};
 return {allowed,beforeDispatch};
}

function beginWorkspaceRequest(owner:string,local:boolean,method:string){
 if(capabilityOwner!==owner||local){advertisedAtomic=undefined;capabilityOwner=owner;workspaceGeneration++;}
 const workspaceRead=!local&&method==='getWorkspace';
 const generation=workspaceRead?++workspaceGeneration:workspaceGeneration;
 if(workspaceRead)advertisedAtomic=undefined;
 return {generation,workspaceRead};
}

function requestOperationId(read:boolean,id:string|undefined,key:string,payload:unknown) {
 if(read)return;
 return id??pendingOperation(key,payload);
}

function extractNativeReceiptId(route:Route,local:boolean):string|Response|undefined {
 const id=route.payload.nativeReceiptOperationId;
 if(id===undefined)return;
 if(!local||!['recordPayment','saveDailySellerWithReceipt'].includes(route.method)||!validReceiptOperationId(id))
  return Response.json({error:{code:'SELLER_RECEIPT_WORKING_INVALID'}},{status:422});
 delete route.payload.nativeReceiptOperationId;
 return id;
}

function nativeOperationId(route:Route,local:boolean):string|Response|undefined {
 if(route.method!=='correctPartyDay')return extractNativeReceiptId(route,local);
 const id=route.payload?.nativeDayOperationId;
 if(!local||!validReceiptOperationId(id))
  return Response.json({error:{code:'DAY_CORRECTION_NOT_AVAILABLE'}},{status:409});
 return id;
}

function guardDayDispatch(day:boolean,beforeDispatch:()=>void){
 if(day&&!androidLocalFirst())throw new Error('DAY_CORRECTION_NOT_AVAILABLE');
 beforeDispatch();
}

function validDayAcknowledgement(day:boolean,result:unknown,operationId:string|undefined){
 if(!day)return true;
 if(!result||typeof result!=='object')return false;
 if('lotteryError' in result)return true;
 return 'committed' in result&&result.committed===true&&'operationId' in result&&result.operationId===operationId;
}

export async function lotteryFetch(path:string,init:RequestInit={}):Promise<Response>{
 const route=resolveRoute(path,init);
 const owner=await lotterySession();
 if(typeof owner!=='string'){advertisedAtomic=undefined;capabilityOwner=undefined;workspaceGeneration++;return owner;}
 const local=androidLocalFirst();
 const day=route.method==='correctPartyDay';
 const nativeReceiptId=nativeOperationId(route,local);
 if(nativeReceiptId instanceof Response)return nativeReceiptId;
 const {generation,workspaceRead}=beginWorkspaceRequest(owner,local,route.method);
 const combined=!local&&route.method==='saveDailySellerWithReceipt';
 const {allowed,beforeDispatch}=combinedGuard(combined,generation,owner,route.payload);
 if(!allowed())return Response.json({error:{code:'SELLER_COMBINED_NOT_AVAILABLE'}},{status:409});
 const read=isLotteryRead(route.method);const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(route.payload)));const signatureKey=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');const key='orbis.lottery.pending.v1:'+owner+':'+route.method+':'+signatureKey;
 if(!allowed())return Response.json({error:{code:'SELLER_COMBINED_NOT_AVAILABLE'}},{status:409});
 const operationId=requestOperationId(read,nativeReceiptId,key,route.payload);
 try{
  const result=await requestOwnerBoundLottery<unknown>(owner,{...route,...(operationId?{operationId}:{})},()=>guardDayDispatch(day,beforeDispatch));
  if(!validDayAcknowledgement(day,result,operationId))
   return Response.json({error:{code:'DAY_COMMIT_UNCONFIRMED'}},{status:409});
  const response=lotteryResponse(route.method,route.method==='getWorkspace'?workspaceCapability(result,local):result);
  if(workspaceRead&&generation===workspaceGeneration&&response.ok&&hasAtomicCapability(result,route.payload.organizationId)){
   advertisedAtomic={owner,organizationId:String(route.payload.organizationId)};
  }
  if(response.ok&&!read){
   sessionStorage.removeItem(key);
   notifyLotteryStatement(owner,route.method);
  }
  return response;
 }catch(error){
  const diagnostic=route.method==='getWorkspace'?workspaceDiagnosticFrom(error):undefined;
  return Response.json({error:{code:lotteryFailureCode(route.method,error),diagnostic}},{status:422});
 }
}

function workspaceCapability(result:unknown,local:boolean){
 if(!result||typeof result!=='object'||!('organization' in result))return result;
 const capabilities='serviceCapabilities' in result&&result.serviceCapabilities&&typeof result.serviceCapabilities==='object'
  ? {...result.serviceCapabilities} as Record<string,unknown>:{};
 if(local)capabilities.partyDayCorrectionV1=true;
 else if('partyDayCorrectionV1' in capabilities)delete capabilities.partyDayCorrectionV1;
 else return result;
 return {...result,serviceCapabilities:capabilities};
}
