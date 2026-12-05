import { createLotterySyncHandler } from './lottery-sync.ts';
import { createCompanySyncHandler } from './company-sync.ts';
import { lockPartySave } from './party-save-lock.ts';
import { readSellerRecovery } from './seller-recovery-read.ts';
import type { SellerRecoveryRequest } from '../../../src/lottery/seller-recovery-contract.ts';
import { exportCompany } from './company-export.ts';
import { createRecoveryEnvelope } from '../../../src/sync/server-recovery-envelope.ts';
import {identicalParty} from '../../../src/demo/party-match.ts';
import {readSharedStatement} from '../../../src/customer-view/read-statement.ts';
import { runProfiles, type ProfileCommand, type ProfileState } from "../../../src/expense-profiles/model.ts";
import {runLottery,type LotteryInput} from '../../../src/lottery/service.ts';
import { compactWorkspace, parseHistoryRequest } from '../../../src/lottery/workspace-history.ts';
import { loadCompactLottery, readLotteryHistory } from './lottery-workspace-read.ts';
import { createDailyLedgerDatabase } from './daily-ledger-db.ts';
import { executeDailyLedgerWeb } from '../../../src/daily-ledger/server-service.ts';
import { today } from '../../../src/accounting/model.ts';
import postgres from 'npm:postgres@3.4.7';
import { createKhataSessionVerifier, createKhataGateway } from '../../../src/accounting/server-gateway.ts';
const env = (key: string) => Deno.env.get(key) ?? '';
const endpoint = new URL(env('KHATA_DATABASE_URL') || env('SUPABASE_DB_URL'));
const ref = 'gqyaxsczlmvppxuoqbox';
if (!((endpoint.hostname === `db.${ref}.supabase.co`) ||
    (endpoint.hostname.endsWith('.pooler.supabase.com') && decodeURIComponent(endpoint.username) === `postgres.${ref}`))) {
    throw new Error('KHATA_DATABASE_TARGET_INVALID');
}
const sql = postgres(endpoint.href, { max: 3, prepare: false, ssl: { rejectUnauthorized: true }, connect_timeout: 8, idle_timeout: 10 });
// Startup readiness checks connectivity only; never reads customer records.
void sql `select 1 as ready`.then(() => console.info('KHATA_DATABASE_CONNECTION_READY'), () => console.warn('KHATA_DATABASE_CONNECTION_UNAVAILABLE'));
// Dedicated credentials cannot fall back to the existing Khata/Lottery connection.
function dailyLedgerDatabase() {
    const url = env('KHATA_DAILY_LEDGER_WEB_DATABASE_URL');
    if (env('KHATA_DAILY_LEDGER_WEB') !== 'enabled' || !url) return undefined;
    let target: URL;
    try { target = new URL(url); }
    catch { return undefined; }
    const login = decodeURIComponent(target.username);
    const validTarget = target.hostname === `db.${ref}.supabase.co` && login === 'orbis_daily_ledger_runtime' ||
        target.hostname.endsWith('.pooler.supabase.com') && login === `orbis_daily_ledger_runtime.${ref}`;
    if (!validTarget || !['postgres:', 'postgresql:'].includes(target.protocol) || target.search || target.hash) {
        return undefined;
    }
    return createDailyLedgerDatabase(postgres(target.href, {
        max: 2, prepare: false, ssl: { rejectUnauthorized: true }, connect_timeout: 8, idle_timeout: 10,
    }));
}
const dailyDatabase = dailyLedgerDatabase();
const dailyLedgerWebTest = Boolean(dailyDatabase) && env('KHATA_DAILY_LEDGER_WEB_ACCESS') === 'verified-session';
// The Daily Ledger service key affects only Daily Ledger commands.
const verify = createKhataSessionVerifier({
    baseUrl: env('ORBIS_CUSTOMER_API_URL') || 'https://orbis-admin-staging.onrender.com',
    verificationKey: env('ORBIS_CUSTOMER_VERIFY_KEY'),
    dailyLedgerCapability: Boolean(dailyDatabase) && !dailyLedgerWebTest,
    dailyLedgerWebTest,
});
const handler = createKhataGateway({ origins: (env('KHATA_ORIGINS') || 'https://orbis-khata.onrender.com,http://127.0.0.1:5173').split(',').map(value => value.trim()).filter(Boolean), verify,
    ...(env('KHATA_COMPANY_SYNC_V2') === 'enabled' ? {
        companySync: createCompanySyncHandler(async work => {
            const { result } = await sql.begin(async tx => ({
                result: await work((statement, params = []) => tx.unsafe(statement, params)),
            }));
            return result;
        }, env('KHATA_COMPANY_SYNC_V2_VOUCHER_WRITE') === 'enabled'),
    } : {}),
    ...(env('KHATA_LOTTERY_SYNC_V2') === 'enabled' ? {
        lotterySync: createLotterySyncHandler(async work => {
            const { result } = await sql.begin(async tx => ({
                result: await work((statement, params = []) => tx.unsafe(statement, params)),
            }));
            return result;
        }),
    } : {}),
    admit:async principal=>{
        const rows=await sql`select orbis_khata.admit_gateway_request(${principal.orbisIdentityId}::uuid) as decision`;
        const decision=rows[0]?.decision;
        if(typeof decision?.allowed!=='boolean'||typeof decision?.retryAfter!=='number'||!Number.isFinite(decision.retryAfter)||decision.retryAfter<0||decision.retryAfter>60){throw new Error('KHATA_ADMISSION_UNAVAILABLE');}
        return decision;
    },
    execute: (principal, operation) => operation.operation === 'daily-ledger'
        ? executeDailyLedgerWeb(dailyDatabase, principal, operation.input, today)
        : sql.begin(async (tx) => {
        if (operation.operation === 'drive-recovery') {
            const actor = principal.orbisIdentityId;
            if (operation.input.actor !== actor) throw new Error('KHATA_RECOVERY_IDENTITY_MISMATCH');
            const wrappingKey = env('KHATA_DRIVE_RECOVERY_WRAP_KEY');
            if (!wrappingKey) throw new Error('KHATA_RECOVERY_NOT_CONFIGURED');
            const envelope = createRecoveryEnvelope(wrappingKey);
            if (operation.input.action === 'link') {
                const sealed = await envelope.seal(actor, {
                    email: String(operation.input.email), key: String(operation.input.key),
                });
                await tx`insert into orbis_khata.drive_account_recovery (identity_id, sealed_record)
                    values (${actor}::uuid, ${sealed}) on conflict (identity_id) do nothing`;
            }
            const rows = await tx`select sealed_record from orbis_khata.drive_account_recovery
                where identity_id = ${actor}::uuid`;
            return rows.length ? envelope.open(actor, rows[0].sealed_record) : null;
        }
        // Central identity stays canonical; product-local ownership preserves historical rows.
        const owners = await tx `select orbis_khata.resolve_ledger_owner(${principal.orbisIdentityId}::uuid) as id`;
        const ledgerOwnerId = owners[0]?.id;
        if (typeof ledgerOwnerId !== 'string') {
            throw new Error('KHATA_OWNER_RESOLUTION_FAILED');
        }
        const lotteryRequest = operation.operation === 'lottery' ? operation.input as LotteryInput : null;
        if (lotteryRequest?.method === 'getWorkspaceHistory') {
            const history = parseHistoryRequest(lotteryRequest.payload);
            return history ? readLotteryHistory(tx, ledgerOwnerId, history) : { lotteryError: 'LOTTERY_HISTORY_REQUEST_INVALID' };
        }
        const compact = lotteryRequest?.method === 'getWorkspace' && lotteryRequest.payload.view === compactWorkspace;
        const compactState = compact ? await loadCompactLottery(tx, ledgerOwnerId, lotteryRequest.payload.organizationId) : null;
        if (compactState?.overBudget) return {lotteryError:'LOTTERY_OPERATIONAL_WORKSPACE_TOO_LARGE'};
        if (operation.operation === 'lottery-seller-recovery') {
            const snapshot = await readSellerRecovery(tx, ledgerOwnerId, operation.input as SellerRecoveryRequest);
            return {version: 1, actor: principal.orbisIdentityId, snapshot};
        }
        if (operation.operation === 'lottery-export') {
            const rows = await tx`select model, value from public.khata_lottery_records where owner_id=${ledgerOwnerId}::uuid order by ordinal`;
            const state: Record<string, unknown[]> = {};
            for (const row of rows) {
                (state[String(row.model)] ??= []).push(row.value);
            }
            return { version: 1, actor: principal.orbisIdentityId, state };
        }
        if (operation.operation === 'company-export') {
            const snapshot = await exportCompany(tx, String(operation.input.company), ledgerOwnerId);
            return { ...snapshot, actor: principal.orbisIdentityId };
        }
        await tx `select set_config('orbis.khata.gateway_verified','v1',true)`;
        await tx `select set_config('orbis.khata.identity',${principal.orbisIdentityId},true),set_config('orbis.khata.display_id',${principal.displayId},true)`;
        await tx `set local role authenticated`;
        await tx `select set_config('request.jwt.claims',${JSON.stringify({ sub: ledgerOwnerId, role: 'authenticated' })},true)`;
        const input = operation.input;
        const pagedRead=['report','inventory-report','expense-report'].includes(operation.operation);
        const reportRevision=pagedRead?(await tx`select public.khata_report_revision_v1(${String(input.company)}::uuid) as version`)[0].version:undefined;
        // The gateway parses/validates JSON before execute. These JSONValue annotations
        // preserve the existing postgres serializer, parameters and transaction behavior.
        if(operation.operation==='customer-relay') {
            const rows=await tx`select orbis_khata.statement_relay_v1(${tx.json(input as postgres.JSONValue)}::jsonb) as data`;
            return rows[0].data;
        }
        if(operation.operation==='party-sharing') {
            const rows=await tx`select orbis_khata.party_sharing_v1(${tx.json(input as postgres.JSONValue)}::jsonb) as data`;
            const shared=rows[0].data;
            if(input.action!=='statement')return shared;
            return readSharedStatement(shared.state,shared.organization,shared.party,String(input.from),String(input.to),Number(input.offset));
        }
        if(operation.operation==='expense-profiles') {
            const command=input as ProfileCommand;
            const loaded=await tx`select public.khata_expense_profiles_v1(${tx.json({company:command.company,action:'load',request:command,...(command.operationId?{operationId:command.operationId}:{})})}::jsonb) as data`;
            const saved=loaded[0].data;
            if(saved.replay)return saved.state;
            const next=await runProfiles(saved.state as ProfileState,command,async payment=>{
                const result=await tx`select public.khata_expense_post_v1(${tx.json(payment as postgres.JSONValue)}::jsonb) as data`;
                return result[0].data;
            });
            if(command.action==='list')return next;
            const committed=await tx`select public.khata_expense_profiles_v1(${tx.json({company:command.company,action:'commit',operationId:command.operationId,request:command,state:next,version:saved.version})}::jsonb) as data`;
            return committed[0].data.state;
        }
        if(operation.operation==='lottery'){
            const request=input as LotteryInput;
            const load={action:'load',request,...(request.operationId?{operationId:request.operationId}:{})};
            const saved=compactState ?? (await tx `select public.khata_lottery_store_v2(${tx.json(load as postgres.JSONValue)}::jsonb) as data`)[0].data;
            if(saved.replay)return saved.result;
            let calculated;
            try{calculated=await runLottery(saved.state,request,principal.orbisIdentityId);}catch(error){
                const code=error&&typeof error==='object'&&'code' in error?String(error.code):'LOTTERY_COMMAND_REJECTED';
                const currentVersion=error&&typeof error==='object'&&'currentVersion' in error?error.currentVersion:undefined;
                return {lotteryError:/^[A-Z_]{2,80}$/u.test(code)?code:'LOTTERY_COMMAND_REJECTED',...(Number.isSafeInteger(currentVersion)&&Number(currentVersion)>=0?{currentVersion}:{})};
            }
            if (compact && JSON.stringify(calculated.result).length > 1_900_000) {
                return {lotteryError:'LOTTERY_OPERATIONAL_WORKSPACE_TOO_LARGE'};
            }
            if(!request.operationId&&calculated.changes.length===0)return calculated.result;
            const commit={action:'commit',version:saved.version,changes:calculated.changes,result:calculated.result,request,operationId:request.operationId??crypto.randomUUID()};
            const result=await tx `select public.khata_lottery_store_v2(${tx.json(commit as postgres.JSONValue)}::jsonb) as data`;
            return result[0].data;
        }
        if((operation.operation==='expense-post'&&input.kind==='reversal')||(operation.operation==='workspace'&&input.action==='correct'&&input.type==='expense')) {
            const exists=await tx`select to_regclass('public.khata_expense_profile_state') as name`;
            if(exists[0].name) {
                const linked=await tx`select 1 from public.khata_expense_profile_state s cross join lateral jsonb_array_elements(s.state->'payments') payment where s.company_id=${input.company as string}::uuid and payment->>'id'=${String(input.parent??input.target)} limit 1`;
                if(linked.length)throw Object.assign(new Error('USE_PROFILE_PAYMENT_CANCEL'),{code:'P0001'});
            }
        }
        if (operation.operation === 'workspace') {
            const result = await tx `select public.khata_workspace_v3(${tx.json(input as postgres.JSONValue)}::jsonb) as data`;
            return result[0].data;
        }
        if (operation.operation === 'retired-companies') {
            return await tx `select id,name,deleted_at,purge_after from public.khata_companies where owner_id=${ledgerOwnerId}::uuid and deleted_at is not null order by deleted_at desc`;
        }
        if (operation.operation === 'companies') {
            const rows = await tx `select id,name from public.khata_companies where owner_id=${ledgerOwnerId}::uuid and deleted_at is null order by created_at,id limit 10001`;
            if (rows.length > 10000) {
                throw new Error('KHATA_COMPANY_LIMIT');
            }
            return rows;
        }
        if (operation.operation === 'create') {
            const row = input.row as Record<string, string>;
            const companies = input.table === 'khata_companies';
            const created = companies
                ? await tx `insert into public.khata_companies(id,name,owner_id) values(${row.id}::uuid,${row.name},${ledgerOwnerId}::uuid) on conflict(id) do nothing returning id,name`
                : await tx `insert into public.khata_parties(id,name,company_id,kind) values(${row.id}::uuid,${row.name},${row.company_id}::uuid,${row.kind}) on conflict(id) do nothing returning id,name`;
            if (created.length) {
                if (companies) {
                    await tx `select public.khata_prepare_company_v2(${row.id}::uuid)`;
                }
                return created[0];
            }
            const existing = companies
                ? await tx `select id,name,owner_id from public.khata_companies where id=${row.id}::uuid`
                : await tx `select id,name,company_id,kind from public.khata_parties where id=${row.id}::uuid`;
            const expected = companies ? { ...row, owner_id: ledgerOwnerId } : row;
            if (!existing.length || Object.entries(expected).some(([key, value]) => existing[0][key] !== value)) {
                throw new Error('KHATA_IDEMPOTENCY_CONFLICT');
            }
            return { id: existing[0].id, name: existing[0].name };
        }
        if (typeof input.company === 'string') {
            const active = await tx `select id from public.khata_companies where id=${input.company}::uuid and owner_id=${ledgerOwnerId}::uuid and deleted_at is null`;
            if (!active.length) {
                throw Object.assign(new Error('COMPANY_NOT_ACCESSIBLE'), { code: 'P0001' });
            }
        }
        if (operation.operation === 'masters') {
            const result = await tx `select public.khata_masters_v2(${String(input.company)}::uuid) as data`;
            return result[0].data;
        }
        if(operation.operation==='party-save'){
            await lockPartySave((statement, parameters) => tx.unsafe(statement, parameters), String(input.company));
            const normalizedName=String(input.name).normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase();
            const parties=await tx`select id,name,phone from public.khata_parties where company_id=${String(input.company)}::uuid and lower(btrim(regexp_replace(normalize(name,NFKC),'[[:space:]]+',' ','g')))=${normalizedName}`;
            const candidate={id:String(input.id),name:String(input.name),phone:String(input.phone??'')};
            if(identicalParty(parties.map(p=>({id:String(p.id),name:String(p.name),phone:String(p.phone)})),candidate))throw Object.assign(new Error('PARTY_ALREADY_EXISTS'),{code:'P0001'});
        }
        if (operation.operation === 'party-save' || operation.operation === 'item-save') {
            const result = await tx `select public.khata_master_save_v2(${operation.operation === 'party-save' ? 'party' : 'item'},${tx.json(input as postgres.JSONValue)}::jsonb) as data`;
            return result[0].data;
        }
        if (operation.operation === 'party-delete' || operation.operation === 'item-delete') {
            await tx `select public.khata_master_delete_v2(${operation.operation === 'party-delete' ? 'party' : 'item'},${String(input.company)}::uuid,${String(input.id)}::uuid)`;
            return null;
        }
        if (operation.operation === 'party-balance') {
            const result = await tx `select public.khata_party_balance_v2(${String(input.company)}::uuid,${String(input.party)}::uuid,${String(input.date)}::date,${String(input.kind)}) as data`;
            return result[0].data;
        }
        if (operation.operation === 'expense-bill') {
            const result = await tx `select public.khata_expense_bill_v2(${tx.json(input.command as postgres.JSONValue)}::jsonb,${tx.json(input.lines as postgres.JSONValue)}::jsonb) as data`;
            return result[0].data;
        }
        if (operation.operation === 'inventory-post') {
            const result = await tx `select public.khata_inventory_post_v1(${tx.json(input as postgres.JSONValue)}::jsonb) as data`;
            return result[0].data;
        }
        if (operation.operation === 'inventory-report') {
            const result = await tx `select public.khata_inventory_report_v1(${String(input.company)}::uuid,${String(input.from)}::date,${String(input.to)}::date,${Number(input.offset)}::integer) as data`;
            return {...result[0].data,revision:reportRevision};
        }
        if (operation.operation === 'expense-post') {
            const result = await tx `select public.khata_expense_post_v2(${tx.json(input as postgres.JSONValue)}::jsonb) as data`;
            return result[0].data;
        }
        if (operation.operation === 'expense-report') {
            const result = await tx `select public.khata_expense_report_v2(${String(input.company)}::uuid,${String(input.from)}::date,${String(input.to)}::date,${Number(input.offset)}::integer) as data`;
            return {...result[0].data,revision:reportRevision};
        }
        if (operation.operation === 'report') {
            const result = await tx `select public.khata_report_v1(${String(input.company)}::uuid,${String(input.from)}::date,${String(input.to)}::date,${input.party as string | null}::uuid,${Number(input.offset)}::integer) as data`;
            return {...result[0].data,revision:reportRevision};
        }
        const result = await tx `select public.khata_post_v1(${String(input.id)}::uuid,${String(input.company)}::uuid,${String(input.party)}::uuid,${String(input.kind)},${String(input.date)}::date,${String(input.amount)},${String(input.method)},${String(input.reference)},${String(input.note)},${input.reverses as string | null}::uuid) as data`;
        return result[0].data;
    }),
});
Deno.serve(handler);
