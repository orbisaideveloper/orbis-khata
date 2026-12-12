import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import sample from './sample-2026-11-20.json'
import { cachedResults, parseFeed, refreshResults } from './result-feed'
const feed = () => ({ schema: 1, results: [structuredClone(sample)] })
beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-20T12:00:00Z')) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
it('retains exactly 30 Indian calendar dates and removes expired/future results', () => {
  expect(parseFeed(feed(), '2026-12-19')).toHaveLength(1)
  expect(parseFeed(feed(), '2026-12-20')).toHaveLength(0)
  expect(parseFeed(feed(), '2026-11-19')).toHaveLength(0)
})
it('rejects duplicate draws, unreviewed OCR, incorrect counts and malicious proof URLs', () => {
  const duplicate = feed(); duplicate.results.push(structuredClone(sample))
  expect(() => parseFeed(duplicate)).toThrow('DUPLICATE_DRAW')
  for (const mutate of [
    (r: typeof sample) => { r.verification = 'review-required' },
    (r: typeof sample) => { r.officialUrl = 'https://evil.example/MN201126.PDF' },
    (r: typeof sample) => { r.tiers[3].numbers.pop() },
    (r: typeof sample) => { r.tiers[3].numbers[0] = '22' },
  ]) { const value = feed(); mutate(value.results[0]); expect(() => parseFeed(value)).toThrow('INVALID_RESULT_FEED') }
})
it('caches a valid download and preserves it on network/validation failure', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, text: async () => JSON.stringify(feed()) }))
  await refreshResults(new AbortController().signal)
  expect(cachedResults()).toHaveLength(1)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
  await expect(refreshResults(new AbortController().signal)).rejects.toThrow('offline')
  expect(cachedResults()).toHaveLength(1)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, text: async () => '{"schema":0}' }))
  await expect(refreshResults(new AbortController().signal)).rejects.toThrow()
  expect(cachedResults()).toHaveLength(1)
})
it('handles a blocked/corrupt cache without touching any financial storage', () => {
  localStorage.setItem('orbis.public-lottery-results.v1', 'broken')
  localStorage.setItem('financial-sentinel', 'untouched')
  expect(cachedResults()).toEqual([])
  expect(localStorage.getItem('financial-sentinel')).toBe('untouched')
})

it('does not publish an impossible draw date or a non-ISO calendar date', () => {
  const calendar = feed()
  calendar.results = [
    { ...sample, date: '2026-11-20' },
    { ...sample, date: '2026-11-31' },
    { ...sample, date: '20/11/2026' },
  ]
  expect(parseFeed(calendar, '2026-12-01').map(row => row.date)).toEqual(['2026-11-20'])
})

it.each([
  ['null feed', null],
  ['null draw row', { schema: 1, results: [null] }],
  ['unknown draw schema', { schema: 1, results: [{ ...sample, schema: 2 }] }],
  ['different consolation number', { schema: 1, results: [{ ...sample, consolation: '0' }] }],
  ['missing prize tier', { schema: 1, results: [{ ...sample, tiers: sample.tiers.slice(1) }] }],
])('rejects %s instead of returning a partial set of prize results', (_name, input) => {
  expect(() => parseFeed(input, '2026-11-20')).toThrow('INVALID_RESULT_FEED')
})

it('retains the last exact published result after a failed HTTP response or oversized download', async () => {
  const signal = new AbortController().signal
  const body = vi.fn(async () => JSON.stringify(feed()))
  const request = vi.fn().mockResolvedValueOnce({ ok: false, text: body })
    .mockResolvedValueOnce({ ok: true, text: async () => ' '.repeat(1_000_001) })
  vi.stubGlobal('fetch', request)
  const previous = cachedResults()
  expect(previous.map(row => [row.date, row.slot, row.draw, row.first.number]))
    .toEqual([[sample.date, sample.slot, sample.draw, sample.first.number]])
  await expect(refreshResults(signal)).rejects.toThrow('RESULT_DOWNLOAD_UNAVAILABLE')
  expect(body).not.toHaveBeenCalled()
  await expect(refreshResults(signal)).rejects.toThrow('RESULT_FEED_TOO_LARGE')
  expect(request).toHaveBeenLastCalledWith(expect.stringContaining('/lottery-results/feed.json'), {
    signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
  })
  expect(cachedResults()).toEqual(previous)
})

it('keeps the newest validated draw when a stale successful snapshot omits it', async () => {
  const evening = { ...sample, slot: '8pm', draw: sample.draw + 1 }
  const response = (results: unknown[]) => ({ ok: true, text: async () => JSON.stringify({ schema: 1, results }) })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response([sample, evening])).mockResolvedValueOnce(response([sample])))
  const signal = new AbortController().signal
  expect(await refreshResults(signal)).toEqual(expect.arrayContaining([evening]))
  expect(await refreshResults(signal)).toEqual(expect.arrayContaining([evening]))
  expect(cachedResults()).toEqual(expect.arrayContaining([evening]))
})
