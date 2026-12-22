import type { FixtureRecords } from './khata-full-synthetic'

const key = 'orbis.khata.test-only.fixture-history.v1'
const seedKey = key + '.last-attempt-seed'
const maxRuns = 100
export type FixtureRun = Readonly<{ seed: number; build: string; records: FixtureRecords; expected: string; advancedExpected?: string; advancedVersion?: 2 }>
type Port = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const bad = () => new Error('QA_FIXTURE_HISTORY_UNREADABLE')

function validRun(input: unknown): input is FixtureRun {
  if (!input || typeof input !== 'object') return false
  const item = input as Partial<FixtureRun>
  return typeof item.seed === 'number' && Number.isInteger(item.seed) && item.seed >= 0 && item.seed <= 10000 &&
    typeof item.build === 'string' && item.build.length > 0 && item.build.length <= 100 &&
    !!item.records && Array.isArray(item.records.daily) && item.records.daily.length === 7 &&
    Array.isArray(item.records.book?.entries) && item.records.book.entries.length === 2 &&
    typeof item.expected === 'string' && item.expected.length > 0 && item.expected.length < 18000 &&
    (item.advancedExpected === undefined || typeof item.advancedExpected === 'string' && item.advancedExpected.length > 0 && item.advancedExpected.length < 30000) &&
    (item.advancedVersion === undefined || item.advancedVersion === 2 && item.advancedExpected !== undefined)
}

export function readFixtureHistory(port: Port): FixtureRun[] {
  const raw = port.getItem(key)
  if (raw === null) return []
  if (raw.length > 2500000) throw bad()
  const data = JSON.parse(raw) as { schema?: unknown; runs?: unknown } | null
  if (data?.schema !== 1 || !Array.isArray(data.runs) || data.runs.length > maxRuns || !data.runs.every(validRun)) throw bad()
  const runs = data.runs
  if (runs.some((run, i) => i > 0 && run.seed <= runs[i - 1].seed)) throw bad()
  return runs
}

export function nextFixtureSeed(history: readonly FixtureRun[]) {
  if (history.length >= maxRuns) throw new Error('QA_FIXTURE_HISTORY_FULL')
  return (history.at(-1)?.seed ?? (100 + crypto.getRandomValues(new Uint16Array(1))[0] % 9000)) + 1
}

export function reserveFixtureSeed(port: Port, history: readonly FixtureRun[]) {
  const previous = port.getItem(seedKey)
  if (previous !== null && !/^(0|[1-9][0-9]{0,4})$/u.test(previous)) throw bad()
  if (history.length >= maxRuns) throw new Error('QA_FIXTURE_HISTORY_FULL')
  const seed = previous === null ? nextFixtureSeed(history) : Math.max(history.at(-1)?.seed ?? 0, Number(previous)) + 1
  if (seed > 10000) throw new Error('QA_FIXTURE_HISTORY_FULL')
  port.setItem(seedKey, String(seed))
  if (port.getItem(seedKey) !== String(seed)) throw bad()
  return seed
}

export function saveFixtureRun(port: Port, original: readonly FixtureRun[], item: FixtureRun) {
  const fresh = readFixtureHistory(port)
  if (JSON.stringify(fresh) !== JSON.stringify(original) || fresh.length >= maxRuns || !validRun(item) ||
      (fresh.length > 0 && item.seed <= fresh.at(-1)!.seed)) throw bad()
  const written = JSON.stringify({ schema: 1, runs: [...fresh, item] })
  port.setItem(key, written)
  if (port.getItem(key) !== written) throw bad()
}

/** Only called from the authenticated-build-gated test panel after explicit confirmation. */
export function resetFixtureHistory(port: Port) {
  port.removeItem(key)
  port.removeItem(seedKey)
  if (port.getItem(key) !== null || port.getItem(seedKey) !== null) throw bad()
}
