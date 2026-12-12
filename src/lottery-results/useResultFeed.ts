import { useEffect, useRef, useState } from 'react'
import { cachedResults, refreshResults } from './result-feed'
import { cachedDocuments, refreshDocuments } from './document-feed'
import { recoverDocument } from './ticket-client'
import { cachedVerifiedPublishedDraw, latestPublishedDraw, newerDrawCandidates, rememberVerifiedPublishedDraw } from './published-draw'

export function useResultFeed(includeNumbers = false, preferPublished = false, discoverPublished = false) {
  const [verified, setVerified] = useState(cachedVerifiedPublishedDraw)
  const [discovered, setDiscovered] = useState<Awaited<ReturnType<typeof recoverDocument>>>(null)
  const [results, setResults] = useState(() => includeNumbers ? cachedResults() : [])
  const [documents, setDocuments] = useState(() => cachedDocuments(preferPublished))
  const [status, setStatus] = useState<'loading' | 'ready' | 'offline'>('loading')
  const lastProbe = useRef(-Infinity)
  const published = latestPublishedDraw(verified ? [...results, verified] : results)
  useEffect(() => {
    if (!discoverPublished) return
    let controller: AbortController | undefined
    let cursor = 0
    const known = published?.date && published.slot ? { date: published.date, slot: published.slot } : undefined
    const probe = async () => {
      if (controller || !navigator.onLine || document.visibilityState === 'hidden' || Date.now() - lastProbe.current < 30000) return
      const candidates = newerDrawCandidates(known)
      const candidate = candidates[cursor % candidates.length]
      if (!candidate) return
      lastProbe.current = Date.now()
      cursor++
      controller = new AbortController()
      const signal = controller.signal
      const timer = window.setTimeout(() => controller?.abort(), 15000)
      try {
        // The existing endpoint returns Sambad PDF only after its full result and PDF are validated.
        // A document-feed link or a clock slot alone is not equivalent proof.
        const receipt = await recoverDocument(candidate.date, candidate.slot, signal)
        if (!signal.aborted && receipt?.sambadUrl) {
          setDiscovered(receipt)
          setVerified(rememberVerifiedPublishedDraw(candidate))
        }
      } catch { /* Offline, unavailable, or incomplete: keep the last verified draw. */ }
      finally { window.clearTimeout(timer); controller = undefined }
    }
    const wake = () => { void probe() }
    wake()
    const timer = window.setInterval(wake, 30000)
    window.addEventListener('online', wake)
    return () => { controller?.abort(); window.clearInterval(timer); window.removeEventListener('online', wake) }
  }, [discoverPublished, published?.date, published?.slot])
  useEffect(() => {
    let current = true
    let controller: AbortController | undefined
    const refresh = async () => {
      if (controller || document.visibilityState === 'hidden') return
      controller = new AbortController()
      const timer = window.setTimeout(() => controller?.abort(), 15000)
      try {
        const [records, links] = await Promise.allSettled([(includeNumbers ? refreshResults(controller.signal) : Promise.resolve([])), refreshDocuments(controller.signal, preferPublished)])
        if (current) {
          if (records.status === 'fulfilled' && records.value.length) setResults(records.value)
          if (links.status === 'fulfilled') setDocuments(links.value)
          setStatus(links.status === 'fulfilled' ? 'ready' : 'offline')
        }
      } catch { if (current) setStatus('offline') }
      finally { window.clearTimeout(timer); controller = undefined }
    }
    const wake = () => { void refresh() }
    wake()
    const timer = window.setInterval(wake, 30000)
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    return () => { current = false; controller?.abort(); window.clearInterval(timer); window.removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake) }
  }, [includeNumbers, preferPublished])
  const withDiscovered = discovered ? documents.map(row => row.date === discovered.date && row.slot === discovered.slot ? { ...discovered, ...row, sambadUrl: row.sambadUrl ?? discovered.sambadUrl } : row) : documents
  const allDocuments = discovered && !withDiscovered.some(row => row.date === discovered.date && row.slot === discovered.slot) ? [...withDiscovered, discovered] : withDiscovered
  return { results, documents: allDocuments, status, published }
}
