import { useRef, useState } from 'react'
import type { Language } from '../i18n'
import { canShareFile, shareCancelled, shareFile } from '../native/share-file'
import { openDocument } from '../native/open-document'
import { inLanguage } from '../localize'

const copy = {
  bn: { prepare: 'বিলের PDF তৈরি করুন', busy: 'PDF তৈরি হচ্ছে…', share: 'বিল শেয়ার করুন', ready: 'PDF প্রস্তুত। শেয়ার মেনু থেকে WhatsApp বেছে নিন।', fallback: 'PDF ডাউনলোড করে WhatsApp-এ ডকুমেন্ট হিসেবে পাঠাতে পারবেন।', failed: 'PDF তৈরি বা শেয়ার করা যায়নি। আবার চেষ্টা করুন, অথবা বিল প্রিন্ট থেকে PDF সেভ করুন।' },
  en: { prepare: 'Prepare bill PDF', busy: 'Preparing PDF…', share: 'Share bill', ready: 'PDF ready. Choose Share bill to send it through WhatsApp.', fallback: 'Download the PDF and attach it as a document in WhatsApp.', failed: 'Could not prepare or share the PDF. Retry, or use Print bill to save a PDF.' },
  hi: { prepare: 'बिल PDF बनाएँ', busy: 'PDF बन रहा है…', share: 'बिल शेयर करें', ready: 'PDF तैयार है। शेयर मेनू से WhatsApp चुनें।', fallback: 'PDF डाउनलोड करके WhatsApp पर दस्तावेज़ की तरह भेजें।', failed: 'PDF बना या शेयर नहीं कर सके। फिर कोशिश करें या बिल प्रिंट से PDF सेव करें।' },
}
export function BillShare({ language, name, printLabel }: Readonly<{ language: Language; name: string; printLabel?: string }>) {
  const host = useRef<HTMLDivElement>(null), guard = useRef(false)
  const [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(false)
  const t = copy[language]
  const shareable = canShareFile(file)
  const [noViewer, setNoViewer] = useState(false)
  const openLabel = inLanguage(language, 'PDF খুলুন', 'PDF खोलें', 'Open PDF')
  const selectedSheets = () => Array.from(host.current?.closest('.bill-review')?.querySelectorAll<HTMLElement>('.bill-sheet') ?? [])
  async function print() {
    if (guard.current) return
    guard.current = true; setBusy(true); setError(false)
    try {
      const sheets = selectedSheets()
      const { printBill } = await import('./bill-print')
      await printBill(sheets, name)
    } catch { setError(true) }
    finally { guard.current = false; setBusy(false) }
  }
  async function prepare() {
    if (guard.current) return
    guard.current = true; setBusy(true); setError(false)
    try {
      const sheets = selectedSheets()
      const { createBillPdf } = await import('./bill-pdf')
      setFile(await createBillPdf(sheets, name))
    } catch { setError(true) }
    finally { guard.current = false; setBusy(false) }
  }
  async function open() {
    if (!file || guard.current) return
    guard.current = true; setError(false); setNoViewer(false)
    try { setNoViewer(await openDocument(file) === 'no-viewer') }
    catch { setError(true) }
    finally { guard.current = false }
  }
  async function share() {
    if (!file || guard.current) return
    guard.current = true; setError(false)
    try { await shareFile(file, name) }
    catch (e) { if (!shareCancelled(e)) setError(true) }
    finally { guard.current = false }
  }
  return <div ref={host} className="bill-share-panel"><div className="bill-share-actions">{printLabel && <button type="button" className="bill-print-button" disabled={busy} onClick={() => { void print() }}>{printLabel}</button>}{!file && <button type="button" disabled={busy} onClick={() => { void prepare() }}>{busy ? t.busy : t.prepare}</button>}{file && <><button type="button" onClick={() => { void open() }}>{openLabel}</button>{shareable && <button type="button" onClick={() => { void share() }}>{t.share}</button>}</>}</div>{file && <p className="books-hint">{shareable ? t.ready : t.fallback}</p>}{noViewer && <output role="alert">{inLanguage(language, 'PDF খোলার অ্যাপ নেই। বিল শেয়ার করুন বেছে নিন।', 'PDF खोलने वाला ऐप नहीं है। बिल शेयर करें चुनें।', 'No compatible PDF viewer. Choose Share bill.')}</output>}{error && <output role="alert">{t.failed}</output>}</div>
}
