import { isAcceptedQaLink, QA_DISCOVERY_ID } from '../customer-view/relay/qa-binding';
import { relayCommand, sameScope, type Link, type RelayCommand } from '../customer-view/relay/model';
import type { ShareCommand } from '../customer-view/contract';
import { authClient } from '../auth/client';
import { androidLocalFirst } from '../native-local/route';
import type { AccountRecovery } from '../sync/account-recovery';
import type { Command, Company, Report } from './model';
import { workspaceDiagnostic, type WorkspaceDiagnostic } from '../lottery/workspace-diagnostic';

function workspaceFailure(result: unknown): { stage: 'domain' | 'shape'; error: Error } | undefined {
    if (result && typeof result === 'object' && 'lotteryError' in result) {
        const reason = typeof result.lotteryError === 'string' && /^[A-Z_]{2,80}$/u.test(result.lotteryError)
            ? result.lotteryError : 'LOTTERY_COMMAND_REJECTED';
        return { stage: 'domain', error: Object.assign(new Error(reason), { reason }) };
    }
    if (!result || typeof result !== 'object' || !('organization' in result)) {
        return { stage: 'shape', error: new Error('LOTTERY_WORKSPACE_RESPONSE_INVALID') };
    }
}

function workspaceFailureStage(stage: WorkspaceDiagnostic['stage'], cause: unknown): WorkspaceDiagnostic['stage'] {
    if ((stage === 'fetch' || stage === 'body') && cause && typeof cause === 'object' &&
        'name' in cause && cause.name === 'TimeoutError') return 'timeout';
    return stage;
}

export type RelayPhase = "session" | "session-ready" | "request" | "response-headers" | "response-body" | "validated";

const responseCharacterLimit = 2_000_000;
const exportDecodeBlockBytes = 64 * 1024;

function appendExportText(text: string, chunk: string) {
    // Keep the existing decoded UTF-16 limit, not a byte or header limit.
    if (text.length + chunk.length > responseCharacterLimit) {
        throw new Error('KHATA_DATA_RESPONSE_INVALID');
    }
    return text + chunk;
}

function decodeExportBlock(decoder: TextDecoder, text: string, bytes: Uint8Array) {
    // Transport chunks can already be large. Do not allocate a decoded string
    // of an entire oversize chunk before applying the character limit.
    for (let offset = 0; offset < bytes.length; offset += exportDecodeBlockBytes) {
        const part = bytes.subarray(offset, offset + exportDecodeBlockBytes);
        text = appendExportText(text, decoder.decode(part, { stream: true }));
    }
    return text;
}

async function readLotteryExportText(response: Response) {
    if (!response.body) return response.text();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) return appendExportText(text, decoder.decode());
            text = decodeExportBlock(decoder, text, value);
        }
    } catch (error) {
        void reader.cancel().catch(() => undefined);
        throw error;
    } finally {
        reader.releaseLock();
    }
}

function readDataResponseText(response: Response, operation: string) {
    return operation === 'lottery-export' || operation === 'customer-relay' ? readLotteryExportText(response) : response.text();
}

function transportDeadline(signal?: AbortSignal) {
    const deadline = AbortSignal.timeout(15000);
    const controller = signal ? new AbortController() : null;
    const transportSignal = controller?.signal ?? deadline;
    const abort = () => controller?.abort(signal?.reason);
    const expire = () => controller?.abort(deadline.reason);
    if(controller){
        signal?.addEventListener('abort', abort, {once:true});
        deadline.addEventListener('abort', expire, {once:true});
        if(signal?.aborted) abort();
        else if(deadline.aborted) expire();
    }
    function dispose() {
        signal?.removeEventListener('abort', abort);
        deadline.removeEventListener('abort', expire);
    }
    return {transportSignal, dispose};
}

function decodeData<T>(text: string, operation: string, status: number) {
    let value: { data: T; code?: string; reason?: string };
    try {
        value = JSON.parse(text);
        if(operation==='customer-relay' && (!value || typeof value!=='object' || Array.isArray(value)))
            throw new SyntaxError('KHATA_DATA_RESPONSE_INVALID');
    } catch(error) {
        if(operation==='customer-relay')throw Object.assign(new Error('KHATA_DATA_RESPONSE_INVALID'),{status});
        throw error;
    }
    return value;
}

export function createKhataDataClient(options: {
    url: string;
    token: () => Promise<string | null>;
    fetchImpl?: typeof fetch;
    signal?: AbortSignal;
    relayPhase?: (phase: RelayPhase) => void;
    beforeSend?: () => void;
}) {
    const endpoint = new URL(options.url);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
        throw new Error('KHATA_DATA_ENDPOINT_INVALID');
    }
    const pending=new Map<string,Promise<unknown>>();
    const cached=new Map<string,{value:unknown;until:number}>();let generation=0;let previousToken:string|null=null;
    const invalidate=()=>{generation++;pending.clear();cached.clear();};
    async function send<T>(operation:string,input:unknown,token:string):Promise<T>{
        const relayPhase = (phase: RelayPhase) => {
            if (operation === 'customer-relay') options.relayPhase?.(phase);
        };
        const target = new URL(endpoint.href);
        if(operation==='customer-relay') target.pathname=target.pathname.replace(/\/$/,'')+'/customer-relay';
        const workspace = operation === 'lottery' && (input as {method?: unknown} | null)?.method === 'getWorkspace';
        const startedAt = Date.now();
        let stage: WorkspaceDiagnostic['stage'] = 'fetch';
        let response: Response | undefined;
        let decodedChars: number | null = null;
        // Keep the original transport deadline on every ordinary product request.
        // A caller-controlled diagnostic composes its own cancellation without
        // replacing the ordinary request's established signal contract.
        const {transportSignal, dispose} = transportDeadline(options.signal);
        try {
            transportSignal.throwIfAborted();
            relayPhase('request');
            options.beforeSend?.();
            response = await (options.fetchImpl ?? fetch)(target.href, {
                method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: transportSignal,
                headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
                body: JSON.stringify({ version: 'orbis.khata.data.v1', operation, input }),
            });
            stage = 'body';
            transportSignal.throwIfAborted();
            relayPhase('response-headers');
            const text = await readDataResponseText(response, operation);
            transportSignal.throwIfAborted();
            relayPhase('response-body');
            decodedChars = text.length;
            stage = 'size';
            if (text.length > responseCharacterLimit) {
                throw new Error('KHATA_DATA_RESPONSE_INVALID');
            }
            stage = 'json';
            const value = decodeData<T>(text, operation, response.status);
            if (!response.ok) {
                stage = 'http';
                const error = new Error('KHATA_DATA_REQUEST_FAILED') as Error & {
                    code?: string;
                    reason?: string;
                    status?: number;
                };
                error.code = typeof value.code === 'string' ? value.code : undefined;
                error.reason = typeof value.reason === 'string' ? value.reason : undefined;
                error.status = response.status;
                throw error;
            }
            const failure = workspace ? workspaceFailure(value?.data) : undefined;
            if (failure) {
                stage = failure.stage;
                throw failure.error;
            }
            relayPhase('validated');
            return value.data;
        } catch (cause) {
            if (!workspace) throw cause;
            const error = cause instanceof Error ? cause : new Error('LOTTERY_UNAVAILABLE');
            const failureStage = workspaceFailureStage(stage, cause);
            throw Object.assign(error, { workspaceDiagnostic: workspaceDiagnostic(startedAt, failureStage, response, decodedChars) });
        } finally {
            dispose();
        }
    }
    async function request<T>(operation:string,input:unknown):Promise<T>{
        const token=await options.token();if(!token){invalidate();previousToken=null;throw new Error('AUTH_REQUIRED');}if(token!==previousToken){invalidate();previousToken=token;}
        const action=(input as {action?:string}|null)?.action;
        const reading=(operation==='expense-profiles'&&action==='list')||['companies','masters','report','inventory-report','expense-report','party-balance'].includes(operation)||(operation==='workspace'&&['settings','accounts','detail','retired-companies','number-preview'].includes(action??''));
        if(!reading){invalidate();try{return await send<T>(operation,input,token);}finally{invalidate();}}
        const key=JSON.stringify([token,operation,input]);const snapshot=cached.get(key);if(snapshot&&snapshot.until>Date.now()){return structuredClone(snapshot.value) as T;}const revision=generation;const existing=pending.get(key);if(existing){return existing as Promise<T>;}
        const result=send<T>(operation,input,token);pending.set(key,result);
        try{const value=await result;if(revision===generation&&(operation==='masters'||(operation==='workspace'&&action==='settings'))){if(cached.size>=50){cached.clear();}cached.set(key,{value:structuredClone(value),until:Date.now()+8000});}return value;}finally{if(pending.get(key)===result){pending.delete(key);}}
    }
    return Object.assign(request,{invalidate});
}
let liveClient:ReturnType<typeof createKhataDataClient>|undefined;
let liveUrl='';
function invalidateKhataReads(){liveClient?.invalidate();}
if(typeof window!=='undefined'){window.addEventListener('khata-refresh',invalidateKhataReads);}
export async function requestKhata<T>(operation: string, input: unknown): Promise<T> {
    if (androidLocalFirst()) {
        // Android local-first never silently falls back to a remote financial POST.
        return (await import('../native-local/runtime')).nativeLocalRequest<T>(operation, input);
    }
    if (import.meta.env.DEV && import.meta.env.VITE_KHATA_DEMO === 'true') {
        return (await import('../demo/store')).demoRequest<T>(operation, input);
    }
    return requestRemoteKhata<T>(operation, input);
}

// This additional restriction is compiled only into the diagnostic Android bundle.
function requestRemoteKhata<T>(operation: string, input: unknown): Promise<T> {
    if (import.meta.env.VITE_KHATA_QA_CENTRE === 'true' && androidLocalFirst()) return Promise.reject(new Error('KHATA_QA_CLOUD_BOOK_BLOCKED'));
    const url = import.meta.env.VITE_KHATA_DATA_URL as string | undefined;
    const client = authClient;
    if (!url || !client) {
        throw new Error('KHATA_DATA_NOT_CONFIGURED');
    }
    if(!liveClient||liveUrl!==url){liveUrl=url;liveClient=createKhataDataClient({url,token:()=>client.central.accessToken()});}
    return liveClient<T>(operation,input);
}
/** Bind the initiated Lottery owner to the exact verified transport token.
 * A later account or workspace switch must not dispatch a pending financial write.
 */
export async function requestOwnerBoundLottery<T>(actor: string, input: unknown, beforeDispatch: () => void): Promise<T> {
    if (androidLocalFirst()) {
        const runtime = await import('../native-local/runtime');
        if (runtime.nativeLocalActor() !== actor) throw new Error('AUTH_REQUIRED');
        beforeDispatch();
        return runtime.nativeLocalRequest<T>('lottery', input);
    }
    if (import.meta.env.DEV && import.meta.env.VITE_KHATA_DEMO === 'true') {
        beforeDispatch();
        return (await import('../demo/store')).demoRequest<T>('lottery', input);
    }
    const url = import.meta.env.VITE_KHATA_DATA_URL as string | undefined;
    const client = authClient;
    if (!url || !client) throw new Error('KHATA_DATA_NOT_CONFIGURED');
    const session = await client.auth.getRelaySession();
    const verified = session.data.session;
    if (session.error || verified?.user.id !== actor || !verified.access_token) throw new Error('AUTH_REQUIRED');
    const token = verified.access_token;
    return createKhataDataClient({url,token:async()=>token,beforeSend:()=>{
        const current=client.central.snapshot();
        if(current?.customer.orbisIdentityId!==actor||current.accessToken!==token)throw new Error('AUTH_REQUIRED');
        beforeDispatch();
    }})<T>('lottery',input);
}
async function accountGateway(actor: string, usage?: 'statement-relay', control?: {signal?:AbortSignal;phase?:(phase:RelayPhase)=>void}) {
    const qaRelayOnly = import.meta.env.VITE_KHATA_QA_CENTRE === 'true' && androidLocalFirst();
    if (qaRelayOnly && usage !== 'statement-relay') throw new Error('KHATA_QA_CLOUD_BOOK_BLOCKED');
    const url = qaRelayOnly
        ? import.meta.env.VITE_KHATA_QA_STATEMENT_URL
        : import.meta.env.VITE_KHATA_DATA_URL as string | undefined;
    if (!url) throw new Error('KHATA_DATA_NOT_CONFIGURED');
    if (qaRelayOnly && url !== 'https://gqyaxsczlmvppxuoqbox.supabase.co/functions/v1/orbis-khata-test-relay') {
        throw new Error('KHATA_QA_RELAY_SCOPE_BLOCKED');
    }
    control?.signal?.throwIfAborted();
    control?.phase?.('session');
    const session = await (usage==='statement-relay' ? authClient?.auth.getRelaySession() : authClient?.auth.getSession());
    // A timed-out discovery must never issue a late request after session restore.
    control?.signal?.throwIfAborted();
    control?.phase?.('session-ready');
    const verified = session?.data.session;
    if (session?.error || verified?.user.id !== actor || !verified.access_token) {
        throw new Error('AUTH_REQUIRED');
    }
    return createKhataDataClient({ url, token: async () => verified.access_token, signal:control?.signal, relayPhase: control?.phase });
}

export async function requestOnlineDailyLedger<T>(actor: string, input: unknown): Promise<T> {
    const request = await accountGateway(actor);
    try { return await request<T>('daily-ledger', input); }
    catch (error) {
        if (error instanceof Error && 'code' in error && typeof error.code === 'string' &&
            /^DAILY_[A-Z_]{1,64}$/u.test(error.code)) {
            throw Object.assign(new Error(error.code), { status: 'status' in error ? error.status : null });
        }
        throw error;
    }
}

export async function requestOnlineCustomerView<T>(actor: string, command: ShareCommand): Promise<T> {
    if (!['list', 'statement', 'recent-statement', 'accept', 'decline'].includes(command.action)) {
        throw new Error('KHATA_CUSTOMER_ACTION_INVALID');
    }
    return (await accountGateway(actor))<T>('party-sharing', command);
}

export async function readOnlineSellerRecovery(actor: string, input: { organizationId: string; partyId: string; occurredAt: string; saleId?: string }): Promise<unknown> {
    return (await accountGateway(actor))('lottery-seller-recovery', input);
}

export async function readOnlineLotteryExport(actor: string): Promise<unknown> {
    return (await accountGateway(actor))('lottery-export', {});
}

export async function readOnlineCompanyExport(actor: string, company: string): Promise<unknown> {
    return (await accountGateway(actor))('company-export', { company });
}

export async function readOnlineCompanies(actor: string): Promise<Company[]> {
    const request = await accountGateway(actor);
    const rows = await request<Company[]>('companies', {});
    if (!Array.isArray(rows) || rows.some(row => typeof row?.id !== 'string' || typeof row?.name !== 'string')) {
        throw new Error('KHATA_COMPANY_LIST_INVALID');
    }
    return rows;
}
export function requestDriveRecovery(actor: string, record?: AccountRecovery): Promise<AccountRecovery | null> {
    const input = record ? { action: 'link', actor, ...record } : { action: 'read', actor };
    return requestRemoteKhata('drive-recovery', input);
}
export async function companies(_owner: string): Promise<Company[]> { return requestKhata<Company[]>('companies', {}); }
export async function createRecord(table: 'khata_companies' | 'khata_parties', row: Record<string, string>): Promise<Company> {
    // The backend derives ownership from the verified central session.
    const { owner_id: _owner, ...safe } = row;
    return requestKhata<Company>('create', { table, row: safe });
}
export async function report(company: string, from: string, to: string, party: string, offset: number): Promise<Report> {
    return requestKhata<Report>('report', { company, from, to, party: party || null, offset });
}
export async function post(command: Command): Promise<void> { await requestKhata<unknown>('post', command); }
export function rejected(error: unknown): boolean {
    const code = (error as {
        code?: string;
        reason?: string;
    })?.code ?? '';
    return /^(22|23|28|42|P0)/.test(code);
}
export async function expenseReport(company: string, from: string, to: string, offset: number): Promise<import('./expense-model').ExpenseReport> { return requestKhata('expense-report', { company, from, to, offset }); }
export async function postExpense(command: import('./expense-model').ExpenseCommand): Promise<void> { await requestKhata('expense-post', command); }

export async function requestStatementRelay<T>(actor: string, command: RelayCommand, control?: {signal?:AbortSignal;phase?:(phase:RelayPhase)=>void}): Promise<T> {
    if (import.meta.env.VITE_KHATA_QA_CENTRE !== 'true' || !androidLocalFirst()) return (await accountGateway(actor,'statement-relay',control))<T>('customer-relay', command);
    if (!relayCommand(command) || command.action === 'invite' || command.action === 'accept' || command.action === 'revoke') {
        throw new Error('KHATA_QA_RELAY_SCOPE_BLOCKED');
    }
    const request = await accountGateway(actor, 'statement-relay',control);
    const rows = await request<unknown>('customer-relay', { action: 'list-scoped', id: QA_DISCOVERY_ID });
    if (!Array.isArray(rows) || rows.length !== 1 || !isAcceptedQaLink(rows[0])) {
        throw new Error('KHATA_QA_RELAY_RESPONSE_INVALID');
    }
    const link = rows[0];
    if (command.action === 'list') return rows as T;
    if (!qaCommandAllowed(command, link)) throw new Error('KHATA_QA_RELAY_SCOPE_BLOCKED');
    return request<T>('customer-relay', { ...command, action: command.action + '-scoped' });
}
function qaCommandAllowed(command: RelayCommand, link: Link) {
    if (command.action === 'list' || command.id !== link.id) return false;
    return link.outgoing
        ? command.action === 'publish' && sameScope(command.patch.scope, link)
        : command.action === 'pull' || command.action === 'ack' || command.action === 'resync';
}
