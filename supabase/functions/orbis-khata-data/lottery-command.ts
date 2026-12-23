import { runLottery, type LotteryInput } from '../../../src/lottery/service.ts';

type SavedLottery = { state?: unknown; version?: string | number | null; replay?: boolean; result?: unknown };
type LotteryRpc = (payload: Record<string, unknown>) => Promise<unknown>;

/** The caller owns the authenticated SQL transaction and resolves the canonical
 * actor. All calculated row changes and the idempotency receipt go into one RPC.
 * Compact reads retain their existing owner lock and bounded result contract. */
export async function executeLotteryCommand(
    rpc: LotteryRpc,
    request: LotteryInput,
    actor: string,
    compactState?: SavedLottery | null,
    clock?: () => Date,
): Promise<unknown> {
    const load = { action: 'load', request, ...(request.operationId ? { operationId: request.operationId } : {}) };
    const saved = compactState ?? await rpc(load) as SavedLottery;
    if (saved.replay) return saved.result;
    let calculated;
    try {
        calculated = await runLottery(saved.state, request, actor, clock);
    } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'LOTTERY_COMMAND_REJECTED';
        const currentVersion = error && typeof error === 'object' && 'currentVersion' in error ? error.currentVersion : undefined;
        return {
            lotteryError: /^[A-Z_]{2,80}$/u.test(code) ? code : 'LOTTERY_COMMAND_REJECTED',
            ...(Number.isSafeInteger(currentVersion) && Number(currentVersion) >= 0 ? { currentVersion } : {}),
        };
    }
    if (compactState && JSON.stringify(calculated.result).length > 1_900_000) {
        return { lotteryError: 'LOTTERY_OPERATIONAL_WORKSPACE_TOO_LARGE' };
    }
    if (!request.operationId && calculated.changes.length === 0) return calculated.result;
    return rpc({ action: 'commit', version: saved.version, changes: calculated.changes,
        result: calculated.result, request, operationId: request.operationId ?? crypto.randomUUID() });
}
