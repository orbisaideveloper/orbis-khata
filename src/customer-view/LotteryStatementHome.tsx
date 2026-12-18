import { useEffect, useState, type ComponentProps } from 'react'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { today } from '../accounting/model'
import { sameScope, type Cache, type LocalLink } from './relay/model'
import { LotteryRelayLedger } from './relay/LotteryRelayLedger'
import { ShareList } from './ShareList'
import { readRelayCache } from './relay/storage'
import { relayStages, relayStageText, sentStatus } from './relay/status'

type Text = (bn: string, hi: string, en: string) => string
const noLinks: Cache = { version: 1, links: {} }

function useLocalStatements(actor?: string) {
  const [snapshot, setSnapshot] = useState({ actor, cache: noLinks, failed: false })
  useEffect(() => {
    if (!actor) return
    let active = true
    let request = 0
    function read() {
      if (!actor) return
      const current = ++request
      void readRelayCache(actor).then(cache => {
        if (active && request === current) setSnapshot({ actor, cache, failed: false })
      }, () => {
        if (active && request === current) setSnapshot(previous => ({
          actor, cache: previous.actor === actor ? previous.cache : noLinks, failed: true,
        }))
      })
    }
    read()
    window.addEventListener('khata-statements-received', read)
    return () => { active = false; window.removeEventListener('khata-statements-received', read) }
  }, [actor])
  return snapshot.actor === actor ? snapshot : { actor, cache: noLinks, failed: false }
}

function statementCopy(item: LocalLink) {
  if (item.link.status !== 'accepted') return undefined
  if (item.link.outgoing && !item.publishedRevision) return undefined
  const copy = item.link.outgoing ? item.published : item.dataset
  return copy && sameScope(copy.scope, item.link) ? copy : undefined
}

function OrganizationStatements({ items, language, sent, onOpen }: Readonly<{items: LocalLink[]; language: Language; sent: boolean; onOpen:(id:string)=>void}>) {
  const t: Text = (bn, hi, en) => inLanguage(language, bn, hi, en)
  const byName = new Intl.Collator(language,{numeric:true,sensitivity:'base'})
  const groups = new Map<string, LocalLink[]>()
  for (const item of items) {
    const entries = groups.get(item.link.company) ?? []
    entries.push(item)
    groups.set(item.link.company, entries)
  }
  const grouped = Array.from(groups)
  grouped.sort(([x,a],[y,b])=>byName.compare(a[0].link.companyName,b[0].link.companyName)||x.localeCompare(y))
  return <div className="lottery-customer-accepted">{grouped.map(([id,entries])=>{
    entries.sort((a,b)=>byName.compare(a.link.partyName,b.link.partyName)||a.link.id.localeCompare(b.link.id))
    return <section className="lottery-customer-source customer-relay-group" key={id}>
      <h3>{entries[0].link.companyName}</h3>
      <ol>{entries.map(item=>{
        const status=sent?sentStatus(item,t,Boolean(statementCopy(item))):undefined
        return <li key={item.link.id}>
          <button className="lottery-customer-sender customer-relay-party" type="button" aria-label={status ? item.link.partyName + ' ' + status : item.link.partyName} onClick={()=>onOpen(item.link.id)}>
            <span>{item.link.partyName}</span>
            {status&&<span className="customer-relay-indicator" aria-hidden="true" title={status}>{item.link.revision>0&&item.link.acknowledged===item.link.revision&&!item.link.resync?'✓':'·'}</span>}
            <span aria-hidden="true">›</span>
          </button>
        </li>
      })}</ol>
    </section>
  })}</div>
}

function renderLotteryStatementDetail({ entry, actor, language, sent, t, select }: Readonly<{
  entry?: LocalLink; actor?: string; language: Language; sent: boolean; t: Text; select: (id: string | null) => void
}>) {
  const copy=entry&&statementCopy(entry)
  const stage=entry&&relayStages(actor).get(entry.link.id)
  const status=sent&&entry?sentStatus(entry,t,Boolean(copy)):null
  const older=sent&&entry&&(entry.publishedRevision??0)<entry.link.revision
  return <section className="customer-relay-detail" aria-label={t('পার্টির স্টেটমেন্ট','पार्टी का विवरण','Party statement')}>
    <button type="button" onClick={()=>select(null)}>{t('তালিকায় ফিরুন','सूची पर लौटें','Back to statement list')}</button>
    {status&&<p>{status}</p>}{stage&&<p><output>{relayStageText(stage,t)}</output></p>}
    {older&&copy&&<p>{t('এই ফোনে থাকা আগের পাঠানো কপি','इस फ़ोन में भेजी गई पिछली प्रति','Earlier sent copy on this device')}</p>}
    {copy?<LotteryRelayLedger key={entry?.link.id} dataset={copy} language={language} through={today()} owner={sent?{}:undefined}/>:<p><output>
      {entry?t('এই ফোনে এখনও স্টেটমেন্টের কপি নেই।','इस फ़ोन में अभी विवरण की प्रति नहीं है।','No statement copy on this device yet.'):t('স্টেটমেন্ট এখন আর পাওয়া যাচ্ছে না।','विवरण अब उपलब्ध नहीं है।','Statement is no longer available.')}
    </output></p>}
  </section>
}

type IncomingLinks = ComponentProps<typeof ShareList>['links']
function includeStatement(item: LocalLink, sent: boolean, legacy?: IncomingLinks) {
  const link = item.link
  if (link.module !== 'lottery' || link.outgoing !== sent) return false
  if (sent) return link.status !== 'revoked'
  if (link.status !== 'accepted') return false
  return Boolean(statementCopy(item)) || !legacy?.some(other =>
    other.status === 'accepted' && other.organizationId === link.company && other.partyId === link.party)
}

export function LotteryStatementHome({ actor, language, incoming, selection, onSelect }: Readonly<{
  actor?: string; language: Language; incoming?: ComponentProps<typeof ShareList>; selection?:string|null; onSelect?:(id:string|null)=>void
}>) {
  const [sent, setSent] = useState(false)
  const [localSelection,setLocalSelection]=useState<{actor?:string;id:string}|null>(null)
  const localId = localSelection?.actor === actor ? localSelection?.id : null
  const selected = onSelect ? selection : localId
  function select(id: string | null) {
    if (onSelect) onSelect(id)
    else setLocalSelection(id ? { actor, id } : null)
  }
  const { cache, failed } = useLocalStatements(actor)
  const t: Text = (bn, hi, en) => inLanguage(language, bn, hi, en)
  const items = Object.values(cache.links).filter(item => includeStatement(item, sent, incoming?.links))
  const delivered = new Set(items.filter(statementCopy).map(({ link }) => link.company + ':' + link.party))
  const fallbackLinks = incoming?.links.filter(link =>
    link.status !== 'accepted' || !delivered.has(link.organizationId + ':' + link.partyId))
  const entry=selected?items.find(item=>item.link.id===selected):undefined
  if (selected) return renderLotteryStatementDetail({ entry, actor, language, sent, t, select })
  return <section className="lottery-customer-home">
    <div className="lottery-customer-switch">
      <button type="button" aria-pressed={!sent} onClick={() => setSent(false)}>{t('আমাকে পাঠানো', 'मुझे भेजे गए', 'Sent to me')}</button>
      <button type="button" aria-pressed={sent} onClick={() => setSent(true)}>{t('আমি পাঠিয়েছি', 'मैंने भेजे', 'Sent by me')}</button>
    </div>
    <div className="lottery-customer-intro"><h2>{t('স্টেটমেন্ট', 'विवरण', 'Statements')}</h2>
      {!sent && <p>{t('মহাজনের পাঠানো লটারির হিসাব', 'महाजन का भेजा लॉटरी विवरण', 'Lottery statements sent by your suppliers')}</p>}</div>
    {failed && <p role="alert">{t('এই ফোনের কপি পড়া যায়নি।', 'फ़ोन की प्रति नहीं पढ़ी जा सकी।', 'Could not read the copies on this device.')}</p>}
    {items.length > 0 && <OrganizationStatements key={String(sent)} items={items} language={language} sent={sent} onOpen={select}/>}
    {sent && !failed && items.length === 0 && <p className="lottery-customer-empty">{t('পাঠানো লটারির হিসাব নেই।', 'भेजे गए लॉटरी विवरण नहीं हैं।', 'No outgoing Lottery statements.')}</p>}
    {!sent && incoming && <ShareList {...incoming} links={fallbackLinks ?? []} compact
      showEmpty={incoming.showEmpty && items.length === 0 && !failed}/>}
  </section>
}
