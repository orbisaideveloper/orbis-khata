import { useEffect, useId, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { CircleCheck } from 'lucide-react'
import { useRecordDialog } from '../accounting/use-record-dialog'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import type { TicketInput, TicketVerdict } from './ticket'
import './ticket-result-dialog.css'

export type TicketOutcome = TicketVerdict | (TicketInput & { status: 'offline' | 'busy' | 'unavailable'; prize: null })

function ticketTitle(status: TicketOutcome['status'], copy: (bn: string, hi: string, en: string) => string) {
  switch (status) {
    case 'win': return copy('পুরস্কারের মিল পাওয়া গেছে', 'पुरस्कार का मिलान मिला', 'Prize match found')
    case 'no_prize': return copy('এই ড্রয়ে পুরস্কারের মিল পাওয়া যায়নি', 'इस ड्रॉ में पुरस्कार का मिलान नहीं मिला', 'No prize match in this draw')
    case 'pending':
    case 'upcoming': return copy('এই ড্রয়ের ফল প্রকাশের অপেক্ষায়', 'इस ड्रॉ का नतीजा आने की प्रतीक्षा है', 'Awaiting draw publication')
    case 'offline': return copy('আপনি অফলাইনে আছেন', 'आप ऑफ़लाइन हैं', 'You are offline')
    case 'busy': return copy('যাচাই ব্যস্ত আছে। একটু পরে আবার চেষ্টা করুন।', 'जाँच व्यस्त है। थोड़ी देर बाद कोशिश करें।', 'Checks are busy. Please try again shortly.')
    case 'unavailable': return copy('এখন যাচাই করা যায়নি', 'अभी जाँच नहीं हो सकी', 'Could not check now')
    default: return copy('এই টিকিটের ফল এখনও নিশ্চিত করা যায়নি', 'इस टिकट का नतीजा अभी तय नहीं है', 'This ticket result is not confirmed yet')
  }
}

export function TicketResultDialog({ outcome, language, opener, onClose }: Readonly<{
  outcome: TicketOutcome; language: Language; opener: RefObject<HTMLButtonElement | null>; onClose: () => void
}>) {
  const dialog = useRecordDialog(onClose)
  const titleId = useId()
  const detailId = useId()
  const copy = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  useEffect(() => {
    const back = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); onClose() }
    const button = opener.current
    window.addEventListener('orbis-native-back', back, true)
    return () => {
      window.removeEventListener('orbis-native-back', back, true)
      if (button?.isConnected) button.focus()
    }
  }, [onClose, opener])
  const resolved = outcome.status === 'win' || outcome.status === 'no_prize'
  return createPortal(<dialog ref={dialog} className="ticket-result-dialog" data-state={outcome.status} aria-labelledby={titleId} aria-describedby={detailId} onCancel={event => { event.preventDefault(); onClose() }}>
    <h2 id={titleId}>{outcome.status === 'win' && <CircleCheck size={23} aria-hidden="true"/>}{ticketTitle(outcome.status, copy)}</h2>
    <div id={detailId}>
      <p className="ticket-result-number">{outcome.series} {outcome.number}</p>
      <p>{outcome.date} · {outcome.slot.toUpperCase()} IST</p>
      {outcome.prize && <p className="ticket-result-prize">
        <strong>{copy('পুরস্কার', 'पुरस्कार', 'Prize')} · {outcome.prize.tier}</strong>
        <span className="ticket-result-amount">₹{outcome.prize.amount.toLocaleString('en-IN')}</span>
      </p>}
      {!resolved && <p>{copy('ফল নিশ্চিত হয়নি। এর অর্থ পুরস্কার নেই, তা নয়।', 'नतीजे की पुष्टि नहीं हुई। इसका मतलब यह नहीं कि कोई इनाम नहीं है।', 'The result is unconfirmed. This does not mean no prize.')}</p>}
    </div>
    <button type="button" onClick={onClose}>{copy('বন্ধ করুন', 'बंद करें', 'Close')}</button>
  </dialog>, document.body)
}
