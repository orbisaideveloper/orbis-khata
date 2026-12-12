import { drawSlots, indiaDate, type DrawSlot } from './result-data'

export type PublishedDraw = { date: string; slot: DrawSlot }
const verifiedKey = 'orbis.verified-published-lottery-draw.v1'

function slotIndex(slot: string) { return drawSlots.indexOf(slot as DrawSlot) }

export function latestPublishedDraw(rows: ReadonlyArray<{ date: string; slot: string }>, today = indiaDate()): PublishedDraw | undefined {
  let latest: PublishedDraw | undefined
  for (const row of rows) {
    if (!row || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue
    const day = Date.parse(row.date)
    const age = (Date.parse(today) - day) / 86400000
    const order = slotIndex(row.slot)
    if (!Number.isFinite(age) || age < 0 || age >= 30 || order < 0 || new Date(day).toISOString().slice(0, 10) !== row.date) continue
    if (!latest || row.date > latest.date || (row.date === latest.date && order > slotIndex(latest.slot))) latest = { date: row.date, slot: row.slot as DrawSlot }
  }
  return latest
}

export function cachedVerifiedPublishedDraw(): PublishedDraw | undefined {
  try { return latestPublishedDraw([JSON.parse(localStorage.getItem(verifiedKey) ?? 'null')]) }
  catch { return undefined }
}

export function rememberVerifiedPublishedDraw(draw: PublishedDraw): PublishedDraw | undefined {
  const previous = cachedVerifiedPublishedDraw()
  const latest = latestPublishedDraw(previous ? [previous, draw] : [draw])
  if (latest) {
    try { localStorage.setItem(verifiedKey, JSON.stringify(latest)) } catch { /* Current session still keeps the result. */ }
  }
  return latest
}

// The schedule only bounds read probes. Crossing a scheduled time never proves publication.
export function newerDrawCandidates(known: PublishedDraw | undefined, now = new Date()): PublishedDraw[] {
  const today = indiaDate(now)
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(now))
  const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10)
  const candidates = [...drawSlots].reverse().flatMap((slot, index) => hour >= [20, 18, 13][index] ? [{ date: today, slot }] : [])
    .concat([...drawSlots].reverse().map(slot => ({ date: yesterday, slot })))
  return candidates.filter(({ date, slot }) => !known || date > known.date || (date === known.date && slotIndex(slot) > slotIndex(known.slot)))
}
