import { createLotteryAccountingService, serialize } from '../../vendor/foundation-lottery/runtime/lottery-accounting-service.js';
import { createLotteryStore, decodeLottery } from '../lottery/domain-store.ts';
import type { LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes.ts';
import { accountingBusinessDate } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingBusinessDate.ts';
import { partyStatement, recentPartyStatement } from './statement.ts';
/** Private server projection; do not commit the disposable store or return its state. */
export async function readSharedStatement(state: unknown, organizationId: string, partyId: string, from: string, to: string, offset: number, recent = false) {
    const store = createLotteryStore(decodeLottery(state));
    const service = createLotteryAccountingService({ prisma: store.client });
    const workspace = await service.getWorkspace({ organizationId }, { materializeRecurringExpenses: false });
    const serialized = serialize(workspace) as LotteryWorkspace;
    return recent ? recentPartyStatement(serialized, partyId, accountingBusinessDate(new Date().toISOString())) : partyStatement(serialized, partyId, from, to, offset);
}
