import type { LocalLink } from './model'

export type RelayStage = 'source' | 'limit' | 'publish' | 'pull' | 'save' | 'ack'
type Text = (bn: string, hi: string, en: string) => string
type Stages = ReadonlyMap<string, RelayStage>
const empty: Stages = new Map()
// The last foreground check only. No raw errors, statement data or external telemetry.
let last: { actor: string; stages: Stages } | undefined
export function rememberRelayStages(actor: string, stages: Stages) { last = { actor, stages } }
export function relayStages(actor?: string): Stages { return last?.actor === actor ? last?.stages ?? empty : empty }
export function clearRelayStages(actor: string) { if (last?.actor === actor) last = undefined }

export function relayStageText(stage: RelayStage, t: Text) {
  switch (stage) {
    case 'source': return t('এই পার্টির হিসাব পড়া যায়নি', 'इस पार्टी का हिसाब पढ़ा नहीं गया', 'Could not read this party’s account')
    case 'limit': return t('হিসাবের কপি পাঠানোর সীমা ছাড়িয়েছে', 'विवरण भेजने की सीमा से बड़ा है', 'Statement exceeds the sharing limit')
    case 'publish': return t('পাঠানো নিশ্চিত হয়নি', 'भेजने की पुष्टि नहीं हुई', 'Sending not confirmed')
    case 'pull': return t('পাঠানো কপি পাওয়া যায়নি', 'भेजी गई प्रति नहीं मिली', 'Could not retrieve the sent copy')
    case 'save': return t('এই ফোনে কপি সেভ করা যায়নি', 'इस फ़ोन पर प्रति सहेजी नहीं गई', 'Could not save the copy on this device')
    case 'ack': return t('কপি সেভ হয়েছে, প্রাপ্তি নিশ্চিত করা যায়নি', 'प्रति सहेजी गई, प्राप्ति की पुष्टि नहीं हुई', 'Copy saved, receipt not confirmed')
  }
}

export function sentStatus(item: LocalLink, t: Text, hasCopy: boolean) {
  const { link, publishedRevision } = item
  if (link.status === 'revoked') return t('লিঙ্ক বন্ধ', 'लिंक बंद', 'Link closed')
  if (link.status === 'pending') return t('আমন্ত্রণ গ্রহণ বাকি', 'निमंत्रण स्वीकार करना बाकी', 'Invitation pending')
  const localRevision = hasCopy ? (publishedRevision ?? 0) : 0
  const version = Math.max(link.revision, localRevision)
  if (!version) return t('এখনও পাঠানো হয়নি', 'अभी भेजा नहीं गया', 'Not sent yet')
  if (link.resync && localRevision <= link.revision) return t('আবার কপি চাওয়া হয়েছে', 'नई प्रति माँगी गई', 'New copy requested')
  if (link.acknowledged === version) return t('পৌঁছেছে', 'पहुँचा', 'Delivered')
  return t('পাঠানো হয়েছে, প্রাপ্তি বাকি', 'भेजा गया, प्राप्ति बाकी', 'Sent, awaiting receipt')
}
