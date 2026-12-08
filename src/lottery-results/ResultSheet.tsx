import { useCallback, useEffect, useRef, useState } from 'react'
import { recoverDocument } from './ticket-client'
import { ArrowUpRight, FileText } from 'lucide-react'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import type { DrawDocument } from './document-feed'
import type { DrawSlot } from './result-data'
import { openNativeLotteryPdf, type PdfSource } from './native-pdf'

type SheetProps = Readonly<{ document?: DrawDocument; date: string; slot: DrawSlot; language: Language; nativePdf?: boolean }>
type SourceOpener = (source: PdfSource, url?: string) => void

function DocumentLabel({ official, language, nativePdf }: Readonly<{ official: boolean; language: Language; nativePdf?: boolean }>) {
  return <><FileText size={17} aria-hidden="true"/><span>{official ? inLanguage(language, 'সরকারি গ্যাজেট', 'सरकारी गज़ट', 'Government Gazette') : inLanguage(language, 'সংবাদ PDF', 'संवाद PDF', 'Sambad PDF')}</span>{!nativePdf && <ArrowUpRight size={15} aria-hidden="true"/>}</>
}

function useDocumentRecovery(date: string, slot: DrawSlot, hasPublishedPdf: boolean) {
  const [recovered, setRecovered] = useState<DrawDocument | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'pending' | 'error'>('idle')
  const active = useRef<AbortController | null>(null)
  const recover = useCallback(async () => {
    if (active.current) return null
    const controller = new AbortController()
    active.current = controller
    setState('busy')
    const timer = window.setTimeout(() => {
      if (controller.signal.aborted) return
      setState('error')
      controller.abort()
    }, 25000)
    controller.signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true })
    try {
      const result = await recoverDocument(date, slot, controller.signal)
      if (controller.signal.aborted) return null
      if (!result?.sambadUrl) { setState('pending'); return null }
      setRecovered(result)
      setState('idle')
      return result.sambadUrl
    } catch {
      if (!controller.signal.aborted) setState('error')
      return null
    } finally {
      window.clearTimeout(timer)
      if (active.current === controller) active.current = null
    }
  }, [date, slot])
  const knownPdf = hasPublishedPdf || Boolean(recovered?.sambadUrl)
  useEffect(() => {
    const wake = () => { if (!knownPdf && globalThis.document.visibilityState !== 'hidden') void recover() }
    wake()
    const timer = window.setInterval(wake, 30000)
    return () => { active.current?.abort(); window.clearInterval(timer) }
    // The parent keys this component by selected date/slot.
  }, [knownPdf, recover])
  return { recovered, recover, state }
}

function useNativeOpener(date: string, slot: DrawSlot, language: Language) {
  const [status, setStatus] = useState<'idle' | 'busy' | 'error'>('idle')
  const inFlight = useRef(false)
  const start = async (source: PdfSource, url?: string) => {
    if (inFlight.current) return
    inFlight.current = true
    setStatus('busy')
    try {
      await openNativeLotteryPdf({ date, slot, source, url, language })
      setStatus('idle')
    } catch {
      setStatus('error')
    } finally {
      inFlight.current = false
    }
  }
  return { start, status }
}

export function ResultSheet({ document, date, slot, language, nativePdf = false }: SheetProps) {
  const copy = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  const { recovered, recover, state } = useDocumentRecovery(date, slot, Boolean(document?.sambadUrl))
  // On Android a newly published URL outranks a previously recovered link.
  const url = nativePdf ? document?.sambadUrl ?? recovered?.sambadUrl : recovered?.sambadUrl ?? document?.sambadUrl
  const { start, status } = useNativeOpener(date, slot, language)
  const openOfficial = (source: PdfSource, selectedUrl?: string) => { void start(source, selectedUrl) }
  let message = copy('ফল প্রকাশিত হলে সংগ্রহ হবে। PDF বোতামেও চেষ্টা করতে পারেন।', 'प्रकाशित होने पर नतीजा प्राप्त होगा। PDF बटन से भी कोशिश करें।', 'Waiting for publication. You can also try the PDF button.')
  if (state === 'busy') message = copy('ফল খোঁজা হচ্ছে…', 'नतीजा खोज रहे हैं…', 'Checking for the result…')
  if (state === 'error') message = copy('এখন সংগ্রহ করা যায়নি। আবার চেষ্টা করুন।', 'अभी प्राप्त नहीं हुआ। फिर कोशिश करें।', 'Could not collect now. Please retry.')
  return <article className="result-sheet" aria-label={copy('ড্রয়ের রেজাল্ট PDF', 'ड्रॉ रिज़ल्ट PDF', 'Draw result PDFs')}>
    <div className="results-document-links">
      <SambadDocument url={url} language={language} nativePdf={nativePdf} busy={state === 'busy' || status === 'busy'} recover={recover} start={start}/>
      <OfficialDocument document={document} date={date} language={language} open={nativePdf ? openOfficial : undefined} busy={status === 'busy'}/>
    </div>
    {!url && <output>{message}</output>}
    {status === 'error' && <output>{copy('অ্যাপে PDF খোলা যায়নি। আবার চেষ্টা করুন।', 'ऐप में PDF नहीं खुला। फिर कोशिश करें।', 'Could not open the in-app PDF. Please retry.')}</output>}
  </article>
}

function SambadDocument({ url, language, nativePdf, busy, recover, start }: Readonly<{
  url?: string; language: Language; nativePdf: boolean; busy: boolean
  recover: () => Promise<string | null>; start: SourceOpener
}>) {
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const label = <DocumentLabel official={false} language={language} nativePdf={nativePdf}/>
  const title = inLanguage(language, 'এই ড্রয়ের লটারি সংবাদ PDF', 'इस ड्रॉ का लॉटरी संवाद PDF', 'Lottery Sambad PDF for this draw')
  const open = async () => {
    if (nativePdf) {
      const result = url ?? await recover()
      if (result && mounted.current) start('sambad', result)
      return
    }
    const popup = window.open('about:blank', '_blank')
    if (popup) popup.opener = null
    const result = await recover()
    if (result && popup && mounted.current) popup.location.href = result
    else popup?.close()
  }
  if (url && !nativePdf) return <a className="results-source" aria-label={title} href={url} target="_blank" rel="noopener noreferrer">{label}</a>
  return <button className="results-source" type="button" aria-label={url ? title : undefined} disabled={busy} onClick={() => { void open() }}>{label}</button>
}

function OfficialDocument({ document, date, language, open, busy }: Readonly<{
  document?: DrawDocument; date: string; language: Language; open?: SourceOpener; busy?: boolean
}>) {
  const title = inLanguage(language, 'এই ড্রয়ের মূল সরকারি গ্যাজেট', 'इस ड्रॉ का मूल आधिकारिक गज़ट', 'Original official gazette for this draw')
  const label = <DocumentLabel official language={language} nativePdf={Boolean(open)}/>
  if (open && document?.officialSource === 'sikkim-6pm') return <button type="button" className="results-source" aria-label={title} disabled={busy} onClick={() => open('sikkim-gazette')}>{label}</button>
  if (open && document?.officialUrl) return <button type="button" className="results-source" aria-label={title} disabled={busy} onClick={() => open('gazette', document.officialUrl)}>{label}</button>
  if (document?.officialSource === 'sikkim-6pm') return <form action="https://www.sikkimlotteries.com/old_result.php" method="post" target="_blank" rel="noopener noreferrer">
    <input type="hidden" name="deardbpdf" value={date.split('-').reverse().join('/')}/>
    <input type="hidden" name="deardb_pdf_btn" value="Download"/>
    <button type="submit" className="results-source" aria-label={title}>{label}</button>
  </form>
  if (document?.officialUrl) return <a className="results-source" aria-label={title} href={document.officialUrl} target="_blank" rel="noopener noreferrer">{label}</a>
  return <div className="results-source results-pending" aria-disabled="true">{label}<span>{inLanguage(language, 'প্রকাশের অপেক্ষায়', 'प्रकाशन की प्रतीक्षा', 'Awaiting publication')}</span></div>
}
