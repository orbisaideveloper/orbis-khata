import { androidLocalFirst } from '../native-local/route';
import { useRef, useState, useCallback, useLayoutEffect } from 'react';
import { requestKhata, requestStatementRelay } from '../accounting/api';
import type { Link, Scope } from './relay/model';
import { displayIdentity, type Share } from './contract';
/** UI state only. Every invitation/revocation is authorized again by the gateway. */
type MasterShare = Omit<Share, "partyType">;
type NativeLinkContext = Readonly<{ actor: string; companyName: string }>;
function toMasterLink(link: Link): MasterShare {
    return { id:link.id, organizationId:link.company, partyId:link.party,
        organization:link.companyName, party:link.partyName, recipient:link.recipient, status:link.status, outgoing:link.outgoing };
}
type InviteDestination = Readonly<{
    actor?: string;
    name?: string;
    context?: NativeLinkContext;
    organization: string;
    party: string;
    recipient: string;
    id: string;
}>;
async function sendMasterInvite({ actor, name, context, organization, party, recipient, id }: InviteDestination) {
    if (actor && name && context) {
        const scope: Scope = { module:'lottery', company:organization, party, companyName:context.companyName, partyName:name };
        await requestStatementRelay(actor, { action:'invite', id, scope, recipient });
    } else {
        await requestKhata('party-sharing', { action:'invite', id, organization, party, recipient });
    }
}
function invalidMasterInvite(ready: boolean, draft: string, native: boolean, actor?: string, name?: string, context?: NativeLinkContext) {
    return !ready || !displayIdentity.test(draft) || (native && (!actor || !name?.trim() || !context?.companyName));
}
type QaLookupFailure = 'session'|'binding'|'config'|'response'|'transport'|'http'|'unknown';
export function classifyQaLookupFailure(cause: unknown): QaLookupFailure {
    if (!(cause instanceof Error)) return 'unknown';
    const {code,status}=cause as Error & {code?: unknown;status?: unknown};
    if (cause.message==='AUTH_REQUIRED' || code==='KHATA_LOGIN_REQUIRED' || status===401) return 'session';
    if (code==='SHARE_NOT_AVAILABLE' && status===403) return 'binding';
    if (cause.message==='KHATA_DATA_NOT_CONFIGURED' || cause.message==='KHATA_QA_RELAY_SCOPE_BLOCKED') return 'config';
    if (cause instanceof SyntaxError || cause.message==='KHATA_DATA_RESPONSE_INVALID' ||
        cause.message==='KHATA_QA_RELAY_RESPONSE_INVALID') return 'response';
    if (typeof status==='number' && Number.isInteger(status) && status>=400 && status<=599) return 'http';
    if (cause instanceof TypeError || cause.name==='AbortError' || cause.name==='TimeoutError') return 'transport';
    return 'unknown';
}
function lookupPhase(status: number, code: unknown) {
    if (status===401) return 'session-rejected';
    if (status===403&&code==='SHARE_NOT_AVAILABLE') return 'approved-binding-denied';
    if (status===403&&code==='KHATA_ORIGIN_DENIED') return 'origin-denied';
    if (status===400&&code==='KHATA_INPUT_INVALID') return 'request-rejected';
    if (status===422&&typeof code==='string'&&/^(?:22|23|28|42|P0)[A-Z0-9]{3}$/u.test(code)) return 'service-operation-rejected';
    if (status===429&&code==='KHATA_RATE_LIMITED') return 'rate-limited';
    if (status===503&&code==='KHATA_DATA_UNAVAILABLE') return 'service-unavailable';
    return 'unclassified-response';
}
/** A bounded HTTP status and fixed phase label only; no provider payload or raw SQLSTATE. */
export function qaLookupHttpEvidence(cause: unknown): string|null {
    if (!(cause instanceof Error)) return null;
    const {status,code}=cause as Error & {status?:unknown;code?:unknown};
    if(typeof status!=='number'||!Number.isInteger(status)||status<400||status>599)return null;
    return 'HTTP '+status+' · '+lookupPhase(status,code);
}
export function useMasterPartyLink(organization: string, context?: NativeLinkContext) {
    const native = androidLocalFirst();
    const existingOnly = native && import.meta.env.VITE_KHATA_QA_CENTRE === 'true';
    const actor = native ? context?.actor : undefined;
    const [links, setLinks] = useState<MasterShare[]>([]), [party, setParty] = useState(''), [draftIntent, setDraftIntent] = useState({ recipient: '', version: 0 }), [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(false), [confirm, setConfirm] = useState<MasterShare | null>(null);
    const [qaLookupFailure,setQaLookupFailure]=useState<{phase:QaLookupFailure;http:string|null}|null>(null);
    const generation = useRef(0), operation = useRef<{
        signature: string;
        id: string;
    } | null>(null), pending = useRef(false);
    const currentDraft = useRef(draftIntent);
    const activeOrganization = useRef<string | null>(null);
    const draft = draftIntent.recipient;
    const setDraft = useCallback((recipient: string) => {
        const intent = { recipient, version: generation.current };
        currentDraft.current = intent;
        setDraftIntent(intent);
    }, []);
    useLayoutEffect(() => {
        const version = generation;
        activeOrganization.current = organization;
        return () => {
            activeOrganization.current = null;
            version.current++;
            currentDraft.current = { recipient: '', version: version.current };
        };
    }, [organization, actor]);
    const active = links.filter(link => link.outgoing && link.organizationId === organization && link.partyId === party && (link.status === 'pending' || link.status === 'accepted'));
    const load = useCallback(async (version: number) => {
        const rows = actor ? (await requestStatementRelay<Link[]>(actor, { action:'list' }))
            .filter(link => link.module === 'lottery').map(toMasterLink)
            : await requestKhata<Share[]>('party-sharing', { action: 'list' });
        if (rows.some(row => row.outgoing && (!row.organizationId || !row.partyId))) {
            throw new Error('LINK_BACKEND_UPDATE_REQUIRED');
        }
        if (version === generation.current) {
            setLinks(rows);
            setReady(true);
        }
    }, [actor]);
    const select = useCallback(async (id: string) => {
        if ((native && !actor) || !organization || activeOrganization.current !== organization) {
            return;
        }
        const version = ++generation.current;
        setParty(id);
        setDraft('');
        setLinks([]);
        setReady(false);
        setError(false);
        setQaLookupFailure(null);
        setConfirm(null);
        operation.current = null;
        try {
            await load(version);
        }
        catch(cause) {
            if (version === generation.current) {
                setError(true);
                if(existingOnly)setQaLookupFailure({phase:classifyQaLookupFailure(cause),http:qaLookupHttpEvidence(cause)});
            }
        }
    }, [actor, load, native, organization, setDraft, existingOnly]);
    function staleDraft() {
        return activeOrganization.current !== organization || (draft && draftIntent.version !== generation.current);
    }
    async function save(id: string, name?: string) {
        if (staleDraft()) return false;
        if (existingOnly) return true;
        // A previously submitted profile handler may resume after its render is stale.
        // Consume the exact draft before releasing the pending gate, not on React commit.
        if (currentDraft.current !== draftIntent) {
            return !currentDraft.current.recipient.trim();
        }
        if (!draft.trim() || active.length) {
            return true;
        }
        if (pending.current || (party && party !== id)) {
            return false;
        }
        if (invalidMasterInvite(ready, draft, native, actor, name, context)) {
            setError(true);
            return false;
        }
        pending.current = true;
        setBusy(true);
        setError(false);
        setParty(id);
        const version = generation.current;
        const signature = JSON.stringify([organization, id, draft, actor, native ? name : undefined]);
        if (operation.current?.signature !== signature) {
            operation.current = { signature, id: crypto.randomUUID() };
        }
        try {
            await sendMasterInvite({ actor, name, context, organization, party:id, recipient:draft, id:operation.current.id });
            await load(version);
            if (version === generation.current) {
                if (currentDraft.current === draftIntent) {
                    setDraft('');
                }
                operation.current = null;
            }
            return true;
        }
        catch {
            if (version === generation.current) {
                setError(true);
            }
            return false;
        }
        finally {
            pending.current = false;
            setBusy(false);
        }
    }
    async function revoke() {
        if (existingOnly || !confirm || pending.current || activeOrganization.current !== organization) {
            return;
        }
        const version = generation.current;
        pending.current = true;
        setBusy(true);
        setError(false);
        try {
            if (actor) await requestStatementRelay(actor, {action:'revoke',id:confirm.id});
            else await requestKhata('party-sharing', { action: 'revoke', id: confirm.id });
            await load(version);
            if (version === generation.current) {
                setConfirm(null);
            }
        }
        catch {
            if (version === generation.current) {
                setError(true);
            }
        }
        finally {
            pending.current = false;
            setBusy(false);
        }
    }
    return { available: !native || Boolean(actor), existingOnly, qaLookupFailure, active, draft, setDraft, ready, busy, error, confirm, setConfirm, select, save, revoke, valid: !draft.trim() || (ready && displayIdentity.test(draft)) };
}
export type MasterLink = ReturnType<typeof useMasterPartyLink>;
