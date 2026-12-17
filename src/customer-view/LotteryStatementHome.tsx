import { useEffect, useState, type ComponentProps } from 'react'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { today } from '../accounting/model'
import { sameScope, type Cache, type LocalLink } from './relay/model'
import { RelayStatement } from './relay/RelayStatement'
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

function OrganizationStatements({ items, language, sent, actor }: Readonly<{items: LocalLink[]; language: Language; sent: boolean; actor?: string}>) {
  const t: Text = (bn, hi, en) => inLanguage(language, bn, hi, en)
  const [open, setOpen] = useState<string | null>(null)
  const stages = relayStages(actor)
  const groups = new Map<string, LocalLink[]>()
  for (const item of items) {
    const entries = groups.get(item.link.company) ?? []
    entries.push(item)
    groups.set(item.link.company, entries)
  }
  return <div className="lottery-customer-accepted">{Array.from(groups, ([id, entries]) =>
    <section className="lottery-customer-source" key={id}>
      <h3>{entries[0].link.companyName}</h3>
      {entries.map(item => {
        const copy = statementCopy(item)
        const status = sent ? sentStatus(item, t, Boolean(copy)) : undefined
        const stage = stages.get(item.link.id)
        const warning = stage && relayStageText(stage, t)
        if (!copy) return <article key={item.link.id} className="customer-link">
          <strong>{item.link.partyName}</strong>{status && <small>{status}</small>}{warning && <small>{warning}</small>}
          {sent && item.link.revision > 0 && <small>{t('এই ফোনে পাঠানো কপি নেই', 'इस फ़ोन में भेजी गई प्रति नहीं है', 'No sent copy on this device')}</small>}
        </article>
        return <article key={item.link.id} className="customer-link">
          <button className="lottery-customer-sender" type="button" aria-expanded={open === item.link.id}
            onClick={() => setOpen(current => current === item.link.id ? null : item.link.id)}>
            <span><strong>{item.link.partyName}</strong>{status && <> <small>{status}</small></>}</span>
            <span aria-hidden="true" className="lottery-customer-chevron">›</span>
          </button>
          {warning && <small>{warning}</small>}
          {open === item.link.id && <>
            {sent && (item.publishedRevision ?? 0) < item.link.revision && <small>
              {t('এই ফোনে থাকা আগের পাঠানো কপি', 'इस फ़ोन में भेजी गई पिछली प्रति', 'Earlier sent copy on this device')}
            </small>}
            <RelayStatement dataset={copy} language={language} from="0001-01-01" to={today()} rowLimit={20}/>
          </>}
        </article>
      })}
    </section>)}</div>
}

export function LotteryStatementHome({ actor, language, incoming }: Readonly<{
  actor?: string; language: Language; incoming?: ComponentProps<typeof ShareList>
}>) {
  const [sent, setSent] = useState(false)
  const { cache, failed } = useLocalStatements(actor)
  const t: Text = (bn, hi, en) => inLanguage(language, bn, hi, en)
  const items = Object.values(cache.links).filter(item => item.link.module === 'lottery' && item.link.outgoing === sent &&
    (sent ? item.link.status !== 'revoked' : Boolean(statementCopy(item) || (item.link.status === 'accepted' && relayStages(actor).has(item.link.id)))))
  const delivered = new Set(items.filter(statementCopy).map(({ link }) => link.company + ':' + link.party))
  const fallbackLinks = incoming?.links.filter(link =>
    link.status !== 'accepted' || !delivered.has(link.organizationId + ':' + link.partyId))
  return <section className="lottery-customer-home">
    <div className="lottery-customer-switch">
      <button type="button" aria-pressed={!sent} onClick={() => setSent(false)}>{t('আমাকে পাঠানো', 'मुझे भेजे गए', 'Sent to me')}</button>
      <button type="button" aria-pressed={sent} onClick={() => setSent(true)}>{t('আমি পাঠিয়েছি', 'मैंने भेजे', 'Sent by me')}</button>
    </div>
    <div className="lottery-customer-intro"><h2>{t('স্টেটমেন্ট', 'विवरण', 'Statements')}</h2>
      {!sent && <p>{t('মহাজনের পাঠানো লটারির হিসাব', 'महाजन का भेजा लॉटरी विवरण', 'Lottery statements sent by your suppliers')}</p>}</div>
    {failed && <p role="alert">{t('এই ফোনের কপি পড়া যায়নি।', 'फ़ोन की प्रति नहीं पढ़ी जा सकी।', 'Could not read the copies on this device.')}</p>}
    {items.length > 0 && <OrganizationStatements key={String(sent)} items={items} language={language} sent={sent} actor={actor}/>}
    {sent && !failed && items.length === 0 && <p className="lottery-customer-empty">{t('পাঠানো লটারির হিসাব নেই।', 'भेजे गए लॉटरी विवरण नहीं हैं।', 'No outgoing Lottery statements.')}</p>}
    {!sent && incoming && <ShareList {...incoming} links={fallbackLinks ?? []} compact
      showEmpty={incoming.showEmpty && items.length === 0 && !failed}/>}
  </section>
}
