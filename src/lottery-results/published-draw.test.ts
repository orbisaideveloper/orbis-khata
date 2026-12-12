import { describe, expect, it } from 'vitest'
import { latestPublishedDraw, newerDrawCandidates } from './published-draw'

describe('verified publication versus schedule', () => {
  it('selects the latest valid cached record and ignores expired, impossible, future or unknown rows', () => {
    expect(latestPublishedDraw([
      { date: '2026-10-22', slot: '8pm' }, { date: '2026-11-19', slot: '8pm' },
      { date: '2026-11-20', slot: '8pm' }, { date: '2026-11-20', slot: '6pm' },
      { date: '2026-11-21', slot: '5pm' }, { date: '2026-11-22', slot: '1pm' },
      { date: '2026-11-31', slot: '8pm' },
    ], '2026-11-21')).toEqual({ date: '2026-11-20', slot: '8pm' })
    expect(latestPublishedDraw([{ date: '2026-10-20', slot: '8pm' }], '2026-11-21')).toBeUndefined()
  })

  it.each([
    ['2026-11-20T18:31:00Z', []],
    ['2026-11-21T07:40:00Z', ['1pm']],
    ['2026-11-21T11:40:00Z', ['1pm']],
    ['2026-11-21T14:40:00Z', ['8pm', '6pm', '1pm']],
  ])('only probes elapsed slots at %s without claiming publication', (now, slots) => {
    const known = { date: '2026-11-20', slot: '8pm' as const }
    expect(newerDrawCandidates(known, new Date(now)).map(candidate => candidate.slot)).toEqual(slots)
    expect(latestPublishedDraw([known], '2026-11-21')).toEqual(known)
  })
})
