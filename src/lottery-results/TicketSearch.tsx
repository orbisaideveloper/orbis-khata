import { useCallback, useEffect, useRef, useState } from 'react'
import { CircleCheck, ScanLine, Search } from 'lucide-react'
import type { IScannerControls } from '@zxing/browser'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import type { DrawSlot } from './result-data'
import { TicketScanner } from './TicketScanner'
import { TicketResultDialog, type TicketOutcome } from './TicketResultDialog'
import { checkTicket } from './ticket-client'
import { parseTicket, ticketFromQr, type TicketInput } from './ticket'

function ticketFailureStatus(error: unknown) {
  if (!navigator.onLine) return 'offline'
  if (error instanceof Error && error.message === 'TICKET_BUSY') return 'busy'
  return 'unavailable'
}

async function resolveTicketCheck(input: TicketInput, signal: AbortSignal): Promise<TicketOutcome> {
  try {
    return await checkTicket(input, signal)
  } catch (error) {
    return { ...input, status: ticketFailureStatus(error), prize: null }
  }
}

export function TicketSearch({ date, slot, language, onDrawChange, onDrawLock }: Readonly<{ date: string; slot: DrawSlot; language: Language; onDrawChange?: (ticket: TicketInput) => void; onDrawLock?: () => void }>) {
  const copy = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  const [series, setSeries] = useState('')
  const [number, setNumber] = useState('')
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const messages = {
    qrFormat: copy('এই QR-এর ধরন চেনা যায়নি। টিকিট দেখে নম্বর লিখুন।', 'यह QR प्रारूप पहचाना नहीं गया। नंबर लिखें।', 'Unrecognized QR format. Enter the printed ticket number.'),
    qrReady: copy('নম্বর পড়া হয়েছে। তারিখ ও সময় মিলিয়ে যাচাই করুন।', 'नंबर पढ़ा गया। तारीख और समय मिलाकर जाँचें।', 'Number read. Confirm the draw date and time, then check.'),
    camera: copy('ক্যামেরা খোলা যায়নি। অনুমতি দিন অথবা নম্বর লিখুন।', 'कैमरा नहीं खुला। अनुमति दें या नंबर लिखें।', 'Camera unavailable. Allow camera access or enter the number.'),
    input: copy('৩০ দিনের মধ্যে সঠিক ড্র, সিরিজ ও পাঁচ অঙ্কের নম্বর দিন।', '30 दिनों के भीतर सही ड्रॉ, सीरीज़ और पाँच अंक दें।', 'Choose a draw within 30 days and enter a valid series and five-digit number.'),

  }
  const [message, setMessage] = useState<keyof typeof messages | ''>('')
  const [verdict, setVerdict] = useState<TicketOutcome | null>(null)
  const resultOpener = useRef<HTMLButtonElement>(null)
  const dismissVerdict = useCallback(() => setVerdict(null), [])
  const [scanned, setScanned] = useState<TicketInput | null>(null)
  const video = useRef<HTMLVideoElement>(null)
  const scanner = useRef<IScannerControls | null>(null)
  const generation = useRef(0)
  const request = useRef<AbortController | null>(null)
  const scanGeneration = useRef(0)
  const stopCamera = useCallback(() => { scanGeneration.current++; scanner.current?.stop(); scanner.current = null; setScanning(false) }, [])
  const invalidate = () => { setScanned(null); generation.current++; request.current?.abort(); request.current = null; setVerdict(null); setMessage(''); setBusy(false) }
  useEffect(() => () => { generation.current++; scanGeneration.current++; request.current?.abort(); scanner.current?.stop() }, [])
  useEffect(() => {
    if (!scanning) return
    const stop = () => { if (document.hidden) stopCamera() }
    const timer = window.setTimeout(stopCamera, 30000)
    document.addEventListener('visibilitychange', stop)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', stop) }
  }, [scanning, stopCamera])
  const startCamera = async () => {
    onDrawLock?.()
    invalidate()
    stopCamera()
    const scan = ++scanGeneration.current
    setScanning(true)
    try {
      const { TicketQrReader, ticketCameraConstraints } = await import('./qr-reader')
      if (scan !== scanGeneration.current) return
      if (!video.current) throw new Error('CAMERA_NOT_READY')
      const controls = await new TicketQrReader().decodeFromConstraints(ticketCameraConstraints(), video.current, (result, _error, control) => {
        if (!result || scan !== scanGeneration.current) return
        const ticket = ticketFromQr(result.getText())
        if (!ticket) { setMessage('qrFormat'); return }
        let input: TicketInput
        try { input = parseTicket({ ...ticket, date: ticket.date ?? date, slot: ticket.slot ?? slot }) }
        catch { setMessage('input'); return }
        control.stop(); scanGeneration.current++; setScanning(false)
        scanner.current = null
        setScanned(input)
        const fullQr = Boolean(ticket.date && ticket.slot)
        if (fullQr) onDrawChange?.(input)
        setSeries(ticket.series); setNumber(ticket.number)
        // A full, validated QR identifies its own draw; use the exact parsed input,
        // never the previous form/date state. Short QR still needs confirmation.
        if (fullQr && (onDrawChange || (input.date === date && input.slot === slot))) {
          setMessage('')
          void verifyTicket(input)
        } else setMessage('qrReady')
      })
      if (scan !== scanGeneration.current) controls.stop()
      else scanner.current = controls
    } catch {
      if (scan !== scanGeneration.current) return
      stopCamera()
      setMessage('camera')
    }
  }
  const verifyTicket = async (input: TicketInput) => {
    if (request.current) return
    const current = generation.current
    if (!navigator.onLine) { setVerdict({ ...input, status: 'offline', prize: null }); return }
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    const timer = window.setTimeout(() => controller.abort(), 30000)
    try {
      const result = await resolveTicketCheck(input, controller.signal)
      if (current === generation.current) setVerdict(result)
    } finally { window.clearTimeout(timer); if (current === generation.current) { request.current = null; setBusy(false) } }
  }
  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault()
    if (request.current) return
    if (scanned && (scanned.date !== date || scanned.slot !== slot)) { setMessage('input'); return }
    stopCamera(); invalidate()
    let input: TicketInput
    try { input = parseTicket({ date, slot, series: series.trim().toUpperCase(), number: number.trim() }) }
    catch { setMessage('input'); return }
    await verifyTicket(input)
  }
  return <section className="ticket-search" aria-labelledby="ticket-search-title">
    <div className="results-section-heading"><h2 id="ticket-search-title">{copy('টিকিট যাচাই', 'टिकट जाँच', 'Check a ticket')}</h2><ScanLine size={20} aria-hidden="true"/></div>
    <p className="ticket-draw-context" role="note"><strong>{date} · {slot.toUpperCase()} IST</strong><br/>{copy('এই নির্বাচিত তারিখ ও সময়ের ফলেই নম্বর যাচাই হবে। কাগজের টিকিটের তারিখ ও সময় মিলিয়ে নিন।', 'नंबर केवल इस चुनी हुई तारीख और समय के नतीजे से जाँचा जाएगा। कागज़ के टिकट की तारीख और समय मिलाएँ।', 'Numbers are checked only against this selected draw. Match the date and time printed on your ticket.')}</p>
    <form onSubmit={submit}>
      <div className="ticket-fields"><label>{copy('সিরিজ', 'सीरीज़', 'Series')}<input aria-label={copy('টিকিট সিরিজ', 'टिकट सीरीज़', 'Ticket series')} value={series} maxLength={3} autoCapitalize="characters" autoComplete="off" placeholder="35B" onChange={event => { onDrawLock?.(); invalidate(); setSeries(event.target.value.toUpperCase()) }}/></label><label>{copy('টিকিট নম্বর', 'टिकट नंबर', 'Ticket number')}<input value={number} inputMode="numeric" maxLength={5} autoComplete="off" placeholder="00000" onChange={event => { onDrawLock?.(); invalidate(); setNumber(event.target.value.replace(/\D/g, '')) }}/></label></div>
      <div className="ticket-actions"><button type="submit" ref={resultOpener} className="results-action-primary" disabled={busy}><Search size={17} aria-hidden="true"/>{busy ? copy('যাচাই হচ্ছে…', 'जाँच जारी…', 'Checking…') : copy('নম্বর যাচাই', 'नंबर जाँचें', 'Check number')}</button><button type="button" onClick={() => { void startCamera() }} disabled={scanning}><ScanLine size={17} aria-hidden="true"/>{copy('QR স্ক্যান', 'QR स्कैन', 'Scan QR')}</button></div>
    </form>
    {scanning && <TicketScanner video={video} onClose={stopCamera} language={language} date={date} slot={slot} feedback={message ? messages[message] : undefined}/>}
    {scanned && <p className="ticket-message"><output><CircleCheck size={18} aria-hidden="true"/> {scanned.date} · {scanned.slot.toUpperCase()} IST · {scanned.series} {scanned.number}</output></p>}
    {message && !scanning && <p className="ticket-message"><output>{messages[message]}</output></p>}
    {verdict && <TicketResultDialog outcome={verdict} language={language} opener={resultOpener} onClose={dismissVerdict}/>}

  </section>
}
