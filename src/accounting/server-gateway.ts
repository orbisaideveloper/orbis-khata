import { isAccountRecovery } from '../sync/account-recovery.ts';
import {boundedGatewayBody,createIngressGuard,GatewayRejection,type AdmissionDecision} from './gateway-admission.ts';
import {relayCommand} from '../customer-view/relay/model.ts';
import {shareCommand} from '../customer-view/contract.ts';
import { profileCommand } from "../expense-profiles/model.ts";
import {lotteryInput} from '../lottery/protocol.ts';
import { workspaceInput } from './workspace-contract.ts';
import { safeBusinessReason } from './business-error.ts';
import { itemInput, partyInput, masterIdentity } from '../master-input.ts';
import { billTotal, inventoryCommand } from '../inventory/model.ts';
import { expenseCommand } from './expense-model.ts';
import { centralDailyAuditGrant, centralDailyLedgerGrant } from '../daily-ledger/central-grant.ts';
import { dailyWebInput } from '../daily-ledger/web-contract.ts';
import type { DailyLedgerPrincipal } from '../daily-ledger/server-service.ts';
type Operation = 'daily-ledger' | 'company-sync' | 'lottery-sync' | 'customer-relay' | 'lottery-seller-recovery' | 'lottery-export' | 'company-export' | 'drive-recovery' | 'party-sharing' | 'expense-profiles' | 'lottery' | 'workspace' | 'retired-companies' | 'masters' | 'party-save' | 'item-save' | 'party-delete' | 'item-delete' | 'party-balance' | 'expense-bill' | 'companies' | 'create' | 'report' | 'post' | 'expense-report' | 'expense-post' | 'inventory-post' | 'inventory-report';
export type KhataPrincipal = DailyLedgerPrincipal & {
    displayId: string;
};
export type KhataOperation = {
    operation: Operation;
    input: Record<string, unknown>;
};
const identity = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
function object(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }
function keys(value: Record<string, unknown>, allowed: readonly string[]) { return Object.keys(value).every(key => allowed.includes(key)); }
function id(value: unknown) { return typeof value === 'string' && uuid.test(value); }
function date(value: unknown) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
        return false;
    }
    const parsed = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function createInput(input: Record<string, unknown>) {
    if (!keys(input, ['table', 'row']) || !object(input.row)) {
        return false;
    }
    const row = input.row;
    const name = typeof row.name === 'string' && row.name.trim().length > 0 && row.name.trim().length <= 120;
    if (!id(row.id) || !name) {
        return false;
    }
    if (input.table === 'khata_companies') {
        return keys(row, ['id', 'name']);
    }
    return input.table === 'khata_parties' && keys(row, ['id', 'name', 'company_id', 'kind']) && id(row.company_id) &&
        ['customer', 'supplier', 'both', 'expense'].includes(String(row.kind));
}
function reportInput(input: Record<string, unknown>) {
    return keys(input, ['company', 'from', 'to', 'party', 'offset']) && id(input.company) &&
        date(input.from) && date(input.to) && String(input.from) <= String(input.to) &&
        (input.party === null || id(input.party)) && typeof input.offset === 'number' && Number.isSafeInteger(input.offset) && input.offset >= 0;
}
function postInput(input: Record<string, unknown>) {
    return keys(input, ['id', 'company', 'party', 'kind', 'date', 'amount', 'method', 'reference', 'note', 'reverses']) &&
        id(input.id) && id(input.company) && id(input.party) && date(input.date) &&
        ['sale', 'purchase', 'receipt', 'payment', 'reversal'].includes(String(input.kind)) &&
        typeof input.amount === 'string' && /^\d{1,12}$/u.test(input.amount) && BigInt(input.amount) > 0n &&
        ['cash', 'bank'].includes(String(input.method)) && typeof input.reference === 'string' && input.reference.length <= 80 &&
        typeof input.note === 'string' && input.note.length <= 500 && (input.reverses === null || id(input.reverses));
}
function pagedReportInput(input: Record<string, unknown>) {
    return keys(input, ['company', 'from', 'to', 'offset']) && id(input.company) &&
        date(input.from) && date(input.to) && String(input.from) <= String(input.to) &&
        Number.isSafeInteger(input.offset) && Number(input.offset) >= 0;
}
function syncSequence(value: unknown) {
    return typeof value === 'string' && /^(0|[1-9]\d{0,18})$/u.test(value) && BigInt(value) <= 9223372036854775807n;
}
function lotteryRecoveryInput(input: Record<string, unknown>) {
    const validOffset = Number.isInteger(input.offset) && Number(input.offset) >= 0 && Number(input.offset) < 2097152;
    if (input.action === 'snapshot-part') return syncSequence(input.after) &&
        (input.head === null || syncSequence(input.head)) && validOffset &&
        keys(input, ['action', 'credential', 'organization', 'epoch', 'registration', 'after', 'head', 'offset']);
    return syncSequence(input.cursor) &&
        (input.item === undefined && input.offset === undefined ||
         Number.isInteger(input.item) && Number(input.item) >= 1 && Number(input.item) <= 16000 && validOffset) &&
        keys(input, ['action', 'credential', 'organization', 'epoch', 'registration', 'cursor', 'item', 'offset']);
}
function lotterySyncInput(input: Record<string, unknown>) {
    if (typeof input.credential !== 'string' || !/^[0-9a-f]{64}$/u.test(input.credential)) return false;
    if (input.action === 'payment') return keys(input, ['action', 'credential', 'command']) && object(input.command);
    if (input.action === 'pair-device') return typeof input.ticket === 'string' && /^[0-9a-f]{64}$/u.test(input.ticket) &&
        keys(input, ['action', 'credential', 'ticket']);
    if (![input.organization, input.epoch, input.registration].every(value => typeof value === 'string' && /^[\w-]{1,128}$/u.test(value))) return false;
    if (input.action === 'snapshot-part' || input.action === 'recover-group') return lotteryRecoveryInput(input);
    if (typeof input.limit !== 'number' || !Number.isInteger(input.limit) || input.limit < 1) return false;
    if (input.action === 'feed') return input.limit <= 500 && syncSequence(input.cursor) &&
        keys(input, ['action', 'credential', 'organization', 'epoch', 'registration', 'cursor', 'limit']);
    return input.action === 'snapshot' && input.limit <= 200 && syncSequence(input.after) &&
        (input.head === null || syncSequence(input.head)) &&
        keys(input, ['action', 'credential', 'organization', 'epoch', 'registration', 'after', 'head', 'limit']);
}
function companySyncInput(input: Record<string, unknown>) {
    if (typeof input.credential!=='string' || !/^[0-9a-f]{64}$/u.test(input.credential)) return false;
    if (input.action==='post-voucher') return keys(input,['action','credential','command']) && object(input.command);
    if (!id(input.company) || typeof input.epoch!=='string' || !/^[\w-]{1,128}$/u.test(input.epoch) ||
        typeof input.registration!=='string' || !/^[\w-]{1,128}$/u.test(input.registration)) return false;
    if (input.action==='snapshot') {
        return keys(input,['action','credential','company','epoch','registration','head','afterModel','afterKey','limit']) &&
            Number.isInteger(input.limit) && Number(input.limit)>=1 && Number(input.limit)<=100 &&
            (input.head===null || syncSequence(input.head)) &&
            ((input.afterModel===null && input.afterKey===null) ||
             (syncSequence(input.head) &&
              typeof input.afterModel==='string' && /^khata_[a-z_]{1,114}$/u.test(input.afterModel) &&
              typeof input.afterKey==='string' && input.afterKey.length>0 && input.afterKey.length<=512 &&
              !input.afterKey.includes('\u0000')));
    }
    if (!syncSequence(input.cursor)) return false;
    if (input.action==='feed') return keys(input,['action','credential','company','epoch','registration','cursor','limit']) &&
        Number.isInteger(input.limit) && Number(input.limit)>=1 && Number(input.limit)<=500;
    return input.action==='recover-group' &&
        keys(input,['action','credential','company','epoch','registration','cursor','item','offset']) &&
        ((input.item===undefined && input.offset===undefined) ||
         (Number.isInteger(input.item) && Number(input.item)>=1 && Number(input.item)<=16000 &&
          Number.isInteger(input.offset) && Number(input.offset)>=0 && Number(input.offset)<2097152));
}
function validOperation(operation: unknown, input: Record<string, unknown>): operation is Operation {
    switch (operation) {
        case 'daily-ledger': return dailyWebInput(input);
        case 'customer-relay': return relayCommand(input);
        case 'drive-recovery':
            return id(input.actor) && (
                input.action === 'read' && keys(input, ['actor', 'action']) ||
                input.action === 'link' && keys(input, ['actor', 'action', 'email', 'key']) && isAccountRecovery(input)
            );
        case 'lottery': return lotteryInput(input);
        case 'lottery-sync': return lotterySyncInput(input);
        case 'company-sync': return companySyncInput(input);
        case 'expense-profiles': return profileCommand(input);
        case 'workspace': return workspaceInput(input);
        case 'lottery-seller-recovery': return keys(input, ['organizationId', 'partyId', 'occurredAt', 'saleId']) && id(input.organizationId) && id(input.partyId) && date(input.occurredAt) && (input.saleId === undefined || id(input.saleId));
        case 'lottery-export':
        case 'retired-companies': return keys(input, []);
        case 'company-export':
        case 'masters': return keys(input, ['company']) && id(input.company);
        case 'party-save': return partyInput(input);
        case 'item-save': return itemInput(input);
        case 'party-delete':
        case 'item-delete': return keys(input, ['company', 'id']) && masterIdentity(input);
        case 'party-balance': return keys(input, ['company', 'party', 'date', 'kind']) && id(input.company) && id(input.party) && date(input.date) && ['sale', 'purchase', 'expense'].includes(String(input.kind));
        case 'expense-bill': {
            if (!keys(input, ['command', 'lines']) || !object(input.command) || !expenseCommand(input.command) || !Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 50) {
                return false;
            }
            try {
                return input.lines.every(l => object(l) && keys(l, ['description', 'quantity', 'unit', 'rate', 'unit_rate']) && typeof l.description === 'string' && Boolean(l.description.trim()) && l.description.length <= 120 && typeof l.quantity === 'string' && /^[1-9]\d{0,11}$/u.test(l.quantity) && typeof l.rate === 'string' && /^(0|[1-9]\d{0,11})$/u.test(l.rate) && typeof l.unit === 'string' && l.unit.length <= 24 && (l.unit_rate === undefined || typeof l.unit_rate === 'string')) && String(billTotal(input.lines.map(l => ({ ...l, item: '', warehouse: '', to: null })))) === input.command.amount;
            }
            catch {
                return false;
            }
        }
        case 'party-sharing': return shareCommand(input);
        case 'inventory-post': return Boolean(inventoryCommand(input));
        case 'inventory-report': return pagedReportInput(input);
        case 'expense-post': return Boolean(expenseCommand(input));
        case 'expense-report': return pagedReportInput(input);
        case 'companies': return keys(input, []);
        case 'create': return createInput(input);
        case 'report': return reportInput(input);
        case 'post': return postInput(input);
        default: return false;
    }
}
export function khataOperation(value: unknown): KhataOperation | null {
    if (!object(value) || !keys(value, ['version', 'operation', 'input']) || value.version !== 'orbis.khata.data.v1' || !object(value.input)) {
        return null;
    }
    const input = value.input;
    if (!validOperation(value.operation, input)) {
        return null;
    }
    return { operation: value.operation, input };
}
function verifiedLedgerGrants(value: Record<string, unknown>, owner: string, requestGrant: boolean) {
    if (!requestGrant) return {};
    const dailyLedger = centralDailyLedgerGrant(value.dailyLedger, owner);
    const dailyLedgerAudit = centralDailyAuditGrant(value.dailyLedgerAudit, owner);
    return { ...(dailyLedger && { dailyLedger }), ...(dailyLedgerAudit && { dailyLedgerAudit }) };
}
export function createCentralVerifier(options: {
    baseUrl: string;
    fetchImpl?: typeof fetch;
    verificationKey?: string;
    dailyLedgerCapability?: boolean;
    dailyLedgerWebTest?: boolean;
    serviceDenialUnavailable?: boolean;
}) {
    const endpoint = new URL(options.baseUrl);
    if (endpoint.protocol !== 'https:' || endpoint.pathname !== '/' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
        throw new Error('CENTRAL_ENDPOINT_INVALID');
    }
    const session = new URL(options.verificationKey ? '/api/v1/service/customer/session' : '/api/v1/customer/session', endpoint);
    const requestGrant = Boolean(options.verificationKey && options.dailyLedgerCapability);
    const testSession = Boolean(options.verificationKey && options.dailyLedgerWebTest);
    if (requestGrant) session.searchParams.set('product', 'orbis-khata');
    return async (token: string): Promise<KhataPrincipal | null> => {
        const response = await (options.fetchImpl ?? fetch)(session.href, {
            credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000),
            headers: { authorization: 'Bearer ' + token, accept: 'application/json', ...(options.verificationKey ? { 'x-orbis-verification-key': options.verificationKey } : {}) },
        });
        if (options.serviceDenialUnavailable && response.status === 403) {
            throw new GatewayRejection(503, 'DAILY_WEB_UNAVAILABLE');
        }
        if (response.status === 401 || response.status === 403) {
            return null;
        }
        if(response.status===429){
            const delay=Number(response.headers.get('retry-after')??'1');
            throw new GatewayRejection(429,'KHATA_RATE_LIMITED',Number.isFinite(delay)&&delay>0?delay:1);
        }
        if (!response.ok) {
            throw new Error('CENTRAL_UNAVAILABLE');
        }
        const text = await response.text();
        if (text.length > 65536) {
            throw new Error('CENTRAL_RESPONSE_INVALID');
        }
        const value: unknown = JSON.parse(text);
        if (!object(value) || value.version !== 'orbis.customer.v1' || !object(value.customer) ||
            typeof value.customer.orbisIdentityId !== 'string' || !identity.test(value.customer.orbisIdentityId) ||
            typeof value.customer.displayId !== 'string' || !/^ORB-U-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/u.test(value.customer.displayId)) {
            throw new Error('CENTRAL_RESPONSE_INVALID');
        }
        const orbisIdentityId = value.customer.orbisIdentityId;
        return { orbisIdentityId, displayId: value.customer.displayId, ...verifiedLedgerGrants(value, orbisIdentityId, requestGrant),
            ...(testSession && { dailyLedgerTestSession: true as const }) };
    };
}
export function createKhataSessionVerifier(options: Parameters<typeof createCentralVerifier>[0]) {
    const legacy = createCentralVerifier({ baseUrl: options.baseUrl, fetchImpl: options.fetchImpl });
    const key = options.verificationKey;
    const dailyLedger = key && key.length >= 32 && key.length <= 256 ? createCentralVerifier({ ...options, serviceDenialUnavailable: true }) : undefined;
    return (token: string, operation: KhataOperation['operation']) => {
        if (operation !== 'daily-ledger') return legacy(token);
        if (!dailyLedger) throw new GatewayRejection(503, 'DAILY_WEB_UNAVAILABLE');
        return dailyLedger(token);
    };
}
function databaseErrorCode(error: unknown) {
    if (!object(error) || typeof error.code !== 'string') {
        return null;
    }
    return /^(?:22|23|28|42|P0)[A-Z0-9]{3}$/u.test(error.code) ? error.code : null;
}
function gatewayJsonReply(headers: Headers, status: number, value: unknown) {
    return new Response(JSON.stringify(value), { status, headers });
}
function acceptGatewayOrigin(origin: string | null, allowed: readonly string[], headers: Headers) {
    if (!origin) return true;
    if (!allowed.includes(origin)) return false;
    headers.set('access-control-allow-origin', origin);
    headers.set('vary', 'Origin');
    return true;
}
function gatewayFailure(error: unknown, headers: Headers, stage: string) {
    if (error instanceof GatewayRejection) {
        if (error.retryAfter !== undefined) {
            headers.set('retry-after', String(Math.max(1, Math.ceil(error.retryAfter))));
        }
        return gatewayJsonReply(headers, error.status, { code: error.code });
    }
    // No tokens, request payloads, credentials or database messages in diagnostics.
    console.warn('KHATA_GATEWAY_FAILURE', { stage, errorName: error instanceof Error ? error.name : 'UnknownError' });
    const code = databaseErrorCode(error);
    if (code) {
        return gatewayJsonReply(headers, 422, { code, reason: safeBusinessReason(error) });
    }
    return gatewayJsonReply(headers, 503, { code: 'KHATA_DATA_UNAVAILABLE' });
}
function parseGatewayOperation(text: string) {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        throw new GatewayRejection(400, 'KHATA_INPUT_INVALID');
    }
    const operation = khataOperation(value);
    if (!operation) {
        throw new GatewayRejection(400, 'KHATA_INPUT_INVALID');
    }
    return operation;
}
type KhataGatewayOptions = {
    origins: readonly string[];
    verify: (token: string, operation: KhataOperation['operation']) => Promise<KhataPrincipal | null>;
    execute: (principal: KhataPrincipal, operation: KhataOperation) => Promise<unknown>;
    admit: (principal: KhataPrincipal) => Promise<AdmissionDecision>;
    lotterySync?: (principal: KhataPrincipal, input: Record<string, unknown>) => Promise<unknown>;
    companySync?: (principal: KhataPrincipal, input: Record<string, unknown>) => Promise<unknown>;
    maximumConcurrent?: number;
};

async function runGatewayOperation(options: KhataGatewayOptions, principal: KhataPrincipal, operation: KhataOperation) {
    if (operation.operation === 'lottery-sync' && options.lotterySync) {
        return options.lotterySync(principal, operation.input);
    }
    if (operation.operation === 'company-sync' && options.companySync) {
        return options.companySync(principal, operation.input);
    }
    return options.execute(principal, operation);
}

export function createKhataGateway(options: KhataGatewayOptions) {
    const acquire=createIngressGuard(options.maximumConcurrent);
    return async (request: Request): Promise<Response> => {
        const origin = request.headers.get('origin');
        const headers = new Headers({ 'cache-control': 'no-store', 'content-type': 'application/json', 'x-content-type-options': 'nosniff' });
        const reply = (status: number, value: unknown) => gatewayJsonReply(headers, status, value);
        if (!acceptGatewayOrigin(origin, options.origins, headers)) {
            return reply(403, { code: 'KHATA_ORIGIN_DENIED' });
        }
        if (request.method === 'OPTIONS') {
            headers.set('access-control-allow-methods', 'POST, OPTIONS');
            headers.set('access-control-allow-headers', 'Authorization, Content-Type');
            return new Response(null, { status: 204, headers });
        }
        if (request.method !== 'POST') {
            return reply(405, { code: 'KHATA_METHOD_DENIED' });
        }
        const token = /^Bearer ([A-Za-z0-9._~-]{1,8192})$/u.exec(request.headers.get('authorization') ?? '')?.[1];
        if (!token) {
            return reply(401, { code: 'KHATA_LOGIN_REQUIRED' });
        }
        let stage = 'input';let release:(()=>void)|undefined;
        try {
            release=acquire();
            const relayPath=new URL(request.url).pathname.endsWith('/customer-relay');
            const operation = parseGatewayOperation(await boundedGatewayBody(request,5000,relayPath));
            if(relayPath && operation.operation!=='customer-relay') throw new GatewayRejection(400,'KHATA_INPUT_INVALID');
            if ((operation.operation === 'lottery-sync' && !options.lotterySync) ||
                (operation.operation === 'company-sync' && !options.companySync)) {
                return reply(404, { code: 'KHATA_OPERATION_UNAVAILABLE' });
            }
            stage = 'central-session';
            const principal = await options.verify(token, operation.operation);
            if (!principal || !identity.test(principal.orbisIdentityId)) {
                return reply(401, { code: 'KHATA_LOGIN_REQUIRED' });
            }
            stage='admission';
            const admission=await options.admit(principal);
            if(!admission.allowed){throw new GatewayRejection(429,'KHATA_RATE_LIMITED',admission.retryAfter);}
            stage = 'product-database';
            const data = await runGatewayOperation(options, principal, operation);
            return reply(200, { data });
        }
        catch (error) {
            return gatewayFailure(error, headers, stage);
        }finally{release?.();}
    };
}
