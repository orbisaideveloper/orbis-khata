// @vitest-environment node
import { expect, it } from 'vitest';
import { runLotterySyntheticQuality } from './lottery-synthetic';

it('runs the checked-in Lottery cases twice without depending on persisted fixture state', async () => {
  const first = await runLotterySyntheticQuality();
  expect(first).toMatchObject({ schema: 1, scope: 'lottery-domain-memory-fixture', status: 'PASS',
    provenance: { offline: 'FIXTURE_STATE_REOPEN', online: 'SIMULATED_RECONNECT',
      isolatedHostedServer: 'NOT_VERIFIED', signedAndroidDevice: 'NOT_VERIFIED' },
  });
  expect(first.results.map(({ id, verdict }) => [id, verdict])).toEqual([
    ['lottery.stockist.return', 'PASS'], ['lottery.stockist.correction-conflict', 'PASS'], ['lottery.seller.direct-post', 'PASS'],
    ['lottery.seller.combined-receipt', 'PASS'], ['lottery.seller.receipt-only', 'PASS'],
    ['lottery.seller.offline-reopen', 'PASS'], ['lottery.customer.reconnect-replay', 'PASS'],
  ]);
  expect(first.results.flatMap(row => row.checks.map(check => check.actual))).toEqual([
    '65', '58500', 'STOCKIST_CORRECTION_CONFLICT', '1', '120', '1', '0', '10000',
    '1', '0', 'SAME_PARTY', '1', '200', '0', '0', 'SAME_PARTY', '1', '200',
    '1', '0', '10000',
    'FIXTURE_OFFLINE', '0', 'FIXTURE_STORE_FAILED', '0', 'FIXTURE_ACK_OFFLINE', '2', '1', '1', '2', '9800',
  ]);
  expect(await runLotterySyntheticQuality()).toEqual(first);
});

it('cannot report an aborted fixture run as a pass', async () => {
  const controller = new AbortController();
  controller.abort();
  expect(await runLotterySyntheticQuality(controller.signal)).toMatchObject({
    status: 'CANCELLED', results: Array(7).fill({ verdict: 'CANCELLED', checks: [] }),
  });
});
