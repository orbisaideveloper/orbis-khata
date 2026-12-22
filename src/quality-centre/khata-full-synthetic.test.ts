import { afterEach, expect, it, vi } from 'vitest'
import { runKhataFullSynthetic } from './khata-full-synthetic'

afterEach(() => vi.unstubAllGlobals())

it('runs both modules through one report, without network or claims about live data', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const progress = vi.fn()
  const report = await runKhataFullSynthetic(undefined, progress)
  expect(report.fixtureStatus).toBe('PASS')
  expect(report.acceptance).toBe('INCOMPLETE')
  expect(report.results).toHaveLength(10)
  expect(new Set(report.results.map(item => item.id)).size).toBe(10)
  expect(report.results.every(item => item.verdict === 'PASS')).toBe(true)
  expect(report.results.find(item => item.id === 'khata.ledger.fixture-reopen')?.checks).toContainEqual({
    field: 'closing paise', expected: '205100', actual: '205100',
  })
  expect(report.acceptanceChecks.every(item => item.verdict === 'NOT_RUN')).toBe(true)
  expect(progress).toHaveBeenLastCalledWith(10, 10)
  expect(fetch).not.toHaveBeenCalled()
})

it('does not mark checks PASS after operator cancellation', async () => {
  const control = new AbortController()
  control.abort()
  const report = await runKhataFullSynthetic(control.signal)
  expect(report.fixtureStatus).toBe('CANCELLED')
  expect(report.acceptance).toBe('INCOMPLETE')
  expect(report.results.some(item => item.verdict === 'PASS')).toBe(false)
  expect(report.results.filter(item => item.id.startsWith('khata.')).map(item => item.verdict)).toEqual(['NOT_RUN', 'NOT_RUN'])
})


it('exercises different values per seed for all three modules and rechecks old stored rows', async () => {
  const first = await runKhataFullSynthetic(undefined, undefined, 21)
  const second = await runKhataFullSynthetic(undefined, undefined, 22)
  expect([first.fixtureStatus, second.fixtureStatus]).toEqual(['PASS', 'PASS'])
  for (const prefix of ['khata.', 'lottery.', 'daily-ledger.']) {
    expect(first.results.filter(row => row.id.startsWith(prefix))).not.toEqual(second.results.filter(row => row.id.startsWith(prefix)))
  }
  const previous = JSON.parse(JSON.stringify(first.records))
  expect((await runKhataFullSynthetic(undefined, undefined, 21, previous)).results).toEqual(first.results)
  previous.book.entries[1].amount_minor = '2'
  const replay = await runKhataFullSynthetic(undefined, undefined, 21, previous)
  expect(replay.fixtureStatus).toBe('FAIL')
  expect(replay.results.find(row => row.id === 'khata.ledger.fixture-reopen')?.verdict).toBe('FAIL')
})
