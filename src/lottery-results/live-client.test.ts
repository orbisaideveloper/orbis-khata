import { afterEach, expect, it, vi } from 'vitest'
import { getLiveVideo, parseLiveVideo } from './live-client'
const draw = { date: '2026-11-22', slot: '1pm' as const }
const now = new Date('2026-11-22T07:32:00Z')
const row = { ...draw, videoId: 'abcdefghijk', checkedAt: now.toISOString(), status: 'live', actualStart: '2026-11-22T07:31:00Z', scheduledStart: null }
it('rejects stale, future, wrong-draw and malformed metadata before opening a player', () => {
  expect(parseLiveVideo(row, draw, now)).toEqual(row)
  for (const change of [{ date: '2026-11-21' }, { slot: '6pm' }, { videoId: 'https://evil.test' }, { checkedAt: '2026-10-01T07:29:00Z' }, { channelId: 'wrong-channel' }, { checkedAt: '2026-11-22T08:00:00Z' }, { actualStart: null }, { status: 'unknown' }]) expect(parseLiveVideo({ ...row, ...change }, draw, now)).toBeNull()
})

it('retains a verified identity beyond status freshness', () => {
 expect(parseLiveVideo({ ...row, checkedAt: '2026-11-22T07:29:00Z' }, draw, now)?.videoId).toBe(row.videoId)
})

afterEach(()=>{
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
it.each([
  '', 'http://edge.example/', 'https://name@edge.example/', 'https://:pass@edge.example/',
  'https://edge.example/?secret=fixture', 'https://edge.example/#internal',
])('will not make a live-data request to an unsafe or unconfigured endpoint (%s)', async base=>{
  vi.stubEnv('VITE_KHATA_DATA_URL',base)
  const fetch = vi.fn()
  vi.stubGlobal('fetch',fetch)
  await expect(getLiveVideo(draw,new AbortController().signal)).resolves.toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})
it('rejects impossible live start times without mistaking an upcoming draw for live',()=>{
  expect(parseLiveVideo({...row, actualStart:'? '},draw,now)).toBeNull()
  expect(parseLiveVideo({...row, actualStart:'2026-11-22T07:32:01Z'},draw,now)).toBeNull()
  expect(parseLiveVideo({...row, status:'upcoming', actualStart:null},draw,now)).toMatchObject({status:'upcoming'})
})
it('fetches one bounded anonymous request and never presents video metadata for another draw',async ()=>{
  vi.stubEnv('VITE_KHATA_DATA_URL','https://edge.example/functions/v1/khata')
  const checkedAt = new Date().toISOString()
  const video = {...row,status:'completed',checkedAt}
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({...draw, date:'2026-11-21', video}))
    .mockResolvedValueOnce(Response.json({...draw, slot:'8pm', video}))
    .mockResolvedValueOnce(Response.json({...draw, video}))
    .mockResolvedValueOnce(new Response(null,{status:503}))
  vi.stubGlobal('fetch',fetch)
  const signal = new AbortController().signal
  await expect(getLiveVideo(draw,signal)).resolves.toBeNull()
  await expect(getLiveVideo(draw,signal)).resolves.toBeNull()
  await expect(getLiveVideo(draw,signal)).resolves.toEqual(video)
  await expect(getLiveVideo(draw,signal)).rejects.toThrow('LIVE_UNAVAILABLE')
  expect(fetch).toHaveBeenNthCalledWith(1,new URL('https://edge.example/functions/v1/orbis-lottery-live'),{
    signal,credentials:'omit',cache:'default',redirect:'error',
  })
})
