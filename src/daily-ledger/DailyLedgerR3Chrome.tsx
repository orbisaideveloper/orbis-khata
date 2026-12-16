import { useEffect, useState } from 'react'
import {
  ArrowDownLeft, ArrowLeft, ArrowUpRight, BookOpen, ChartNoAxesColumnIncreasing, ChevronRight,
  CircleHelp, PieChart, House, Menu, Settings, Tag, Target, Users, Wallet, CalendarDays, Store, Info, Eye, EyeOff,
} from 'lucide-react'
import type { BusinessRow } from './BusinessOverview'
import type { Language } from '../i18n'
import { budgets, budgetSpentPercent } from './budget'
import { displayAmount, label, locale } from './copy'
import { summarize, type Entry } from './journal'
import { effectiveLedgerEntries } from './ledger-rows'
import { r3Greeting, r3Text, shellText } from './shell-copy'
import type { LedgerPage, LedgerSection } from './shell-navigation'
import { explainWalletBalance, shellSummary } from './shell-summary'
import './daily-ledger-r3.css'

export function R3Header({language, onMenu, onBack}: Readonly<{
  language: Language; onMenu:()=>void; onBack:()=>void
}>) {
  const [hour, setHour] = useState(() => new Date().getHours())
  useEffect(() => {
    const update = () => setHour(new Date().getHours())
    const id = window.setInterval(update, 60_000)
    document.addEventListener('visibilitychange', update)
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', update) }
  }, [])
  return <header className="ms-header dl-r3-header" lang={language}>
    <div className="dl-r3-header-inner">
      <button type="button" className="ms-iconbtn" aria-haspopup="dialog" aria-label={shellText(language,'menu')} onClick={onMenu}><Menu aria-hidden="true"/></button>
      <div className="dl-r3-brand">
        <div><span className="dl-r3-orbis">ORBIS</span><h1 tabIndex={-1}>{r3Text(language)[0]}</h1></div>
        <span className="dl-r3-greeting">{r3Greeting(language,hour)}</span>
      </div>
      <button type="button" className="ms-iconbtn" aria-label={shellText(language,'back')} onClick={onBack}><ArrowLeft aria-hidden="true"/></button>
    </div>
  </header>
}

function r3ActiveTab(page:LedgerPage) {
  if (page==='home' || page==='people' || page==='business') return page
  if (['budget','categories','bills'].includes(page)) return 'budget'
  return undefined
}

export function R3Bottom({language, page, inactive, open, home}: Readonly<{
  language: Language; page: LedgerPage; inactive: boolean; open:(page:LedgerPage)=>void; home:()=>void
}>) {
  const [,budget,dues] = r3Text(language)
  const active = r3ActiveTab(page)
  const tabs = [
    ['home', label(language,'homeTab'), House],
    ['business',shellText(language,'businessTab'),BookOpen],
    ['budget',budget,PieChart],
    ['people',dues,Users],
  ] as const
  return <nav className="ms-bottom daily-tab-bar dl-r3-bottom" lang={language} aria-label={shellText(language,'shortcuts')}
    inert={inactive} aria-hidden={inactive || undefined}>
    {tabs.map(([target,name,Icon])=><button key={target} type="button" aria-current={active===target?'page':undefined}
      onClick={target==='home' ? home : ()=>open(target)}><Icon aria-hidden="true"/><span>{name}</span></button>)}
  </nav>
}

const menuIcons = {history:BookOpen, budget:PieChart, people:Users, categories:Tag, business:BookOpen, bills:CalendarDays,
  reports:ChartNoAxesColumnIncreasing, balances:Wallet, settings:Settings, help:CircleHelp}
export type R3MenuKey = keyof typeof menuIcons
export function R3MenuItem({target,name,run}: Readonly<{target:R3MenuKey;name:string;run:()=>void}>) {
  const Icon = menuIcons[target]
  return <button className="dl-r3-menurow" type="button" onClick={run}><Icon aria-hidden="true"/><span>{name}</span><ChevronRight aria-hidden="true"/></button>
}
type Account = 'all'|'cash'|'bank'

function BudgetCard({entries,through,language,open}:Readonly<{
  entries:readonly Entry[];through:string;language:Language;open:()=>void
}>) {
  const rows = budgets(effectiveLedgerEntries(entries),through,false,undefined,true)
  const {limit,actual} = rows.reduce((totals,row)=>({limit:totals.limit+(row.limit??0n),actual:totals.actual+row.actual}),{limit:0n,actual:0n})
  const percentage = budgetSpentPercent(limit,actual)
  const amount = (minor:bigint) => displayAmount(minor,language)
  return <button type="button" className="dl-r3-card dl-r3-budget-card" onClick={open}>
    <span className="dl-r3-sectionbar"><Target aria-hidden="true"/>{shellText(language,'budget')}
      <span className="dl-r3-card-details">{r3Text(language)[11]}<ChevronRight aria-hidden="true"/></span></span>
    <span className="dl-r3-budgetbody">
      <span className="dl-r3-spread"><b>{limit > 0n ? amount(limit) + ' ' + {en:'budgeted',bn:'এর মধ্যে খরচ',hi:'के बजट में खर्च'}[language] : shellText(language,'noBudget')}</b><b>{amount(actual)}</b></span>
      {limit > 0n && <span className="dl-r3-progress"><progress aria-label={shellText(language,'budget')} max={100} value={Number(percentage>100n?100n:percentage)}/><b>{new Intl.NumberFormat(locale[language]).format(percentage)}%</b></span>}
    </span>
  </button>
}

function useHomeAmountVisibility(key: 'dues'|'business', fallback: boolean) {
  const storageKey = 'orbis.daily-ledger.home.show-' + key
  const [visible, setVisible] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      return saved === null ? fallback : saved === 'true'
    } catch { return fallback }
  })
  function toggle() {
    const next = !visible
    setVisible(next)
    try { localStorage.setItem(storageKey, String(next)) } catch { /* current session is still usable */ }
  }
  return {visible, toggle}
}

function HomeSummaryCard({title,hint,Icon,metrics,visible,onToggle,toggleLabel,onOpen}: Readonly<{
  title:string;hint:string;Icon:typeof Users;metrics:readonly (readonly [string,string])[];visible:boolean;
  onToggle:()=>void;toggleLabel:string;onOpen:()=>void
}>) {
  const Visibility = visible ? EyeOff : Eye
  return <section className="dl-r3-home-summary">
    <div className="dl-r3-home-summary-heading">
      <button className="dl-r3-home-module" type="button" onClick={onOpen}>
        <span className="dl-r3-home-module-icon"><Icon aria-hidden="true"/></span>
        <span><strong>{title}</strong><small>{hint}</small></span>
        <ChevronRight aria-hidden="true"/>
      </button>
      <button type="button" className="dl-r3-home-visibility" aria-label={toggleLabel} onClick={onToggle}>
        <Visibility aria-hidden="true"/>
      </button>
    </div>
    <dl className="dl-r3-home-summary-amounts">
      {metrics.map(([caption,value])=><div key={caption}><dt>{caption}</dt><dd>{visible ? value : '•••'}</dd></div>)}
    </dl>
  </section>
}

export function R3HomeOverview({entries,language,from,through,currentDay,account,open,onBusiness,businessRows,today}: Readonly<{
  entries:readonly Entry[];language:Language;from:string;through:string;currentDay:string;account:Account;
  open:(page:LedgerPage,section?:LedgerSection)=>void;onBusiness:()=>void;businessRows?:readonly BusinessRow[];today:()=>void
}>) {
  const s = (key: Parameters<typeof shellText>[1]) => shellText(language,key)
  const amount = (minor:bigint) => displayAmount(minor,language)
  const totals = shellSummary(entries,from,through,account==='all'?undefined:account,'party-only')
  const dues = useHomeAmountVisibility('dues',true)
  const business = useHomeAmountVisibility('business',false)
  const periodRows = businessRows?.filter(row=>row.date>=from && row.date<=through)
  const collections = periodRows?.reduce((sum,row)=>row.kind==='collection'?sum+row.minor:sum,0n)
  const expenses = periodRows?.reduce((sum,row)=>row.kind==='expense'?sum+row.minor:sum,0n)
  const businessAmount = (value:bigint|undefined) => value===undefined ? '—' : amount(value)
  const {balance} = summarize(effectiveLedgerEntries(entries),through)
  const net = account==='all' ? balance.cash+balance.bank : balance[account]
  const historical = through < currentDay
  const balanceName = historical ? s('closing') : r3Text(language)[10]
  const accountName = account === 'all' ? undefined : label(language,account)
  const closeDate = historical ? new Intl.DateTimeFormat(locale[language], {
    dateStyle:'medium',timeZone:'UTC',
  }).format(new Date(through)) : undefined
  const balanceTitle = [balanceName,accountName,closeDate].filter(Boolean).join(' · ')
  const metrics = [
    [s('income'),totals.income,ArrowDownLeft,'in','reports'],
    [s('expenses'),totals.expense,ArrowUpRight,'out','reports'],
  ] as const
  const [, , , , , todayLabel, , , todayHint, reportsHint]=r3Text(language)
  const tiles = [
    ['today',todayLabel,todayHint,BookOpen,'today',today],
    ['reports',label(language,'reportsTab'),reportsHint,ChartNoAxesColumnIncreasing,'report',()=>open('reports')],
  ] as const
  return <>
    <section className="dl-r3-card" aria-label={balanceTitle}>
      <div className="dl-r3-balance-hero"><button type="button" className="dl-r3-hero" onClick={()=>open('balances')}>
        <span className="dl-r3-wallet"><Wallet aria-hidden="true"/></span>
        <span><small>{balanceTitle}</small><strong className="ms-cash">{amount(net)}</strong></span>
      </button>
      <button type="button" className="dl-r3-balance-info" aria-label={s('balanceDetails')}
        onClick={()=>open('balances','balanceDetails')}><Info aria-hidden="true"/></button>
      </div>
      <div className="dl-r3-metrics">{metrics.map(([name,total,Icon,tone,target])=><button className="dl-r3-metric"
        type="button" key={name} data-tone={tone} onClick={()=>open(target)}>
        <span className="dl-r3-tileicon"><Icon aria-hidden="true"/></span><span><small>{name}</small><strong>{amount(total)}</strong></span></button>)}</div>
      {accountName && <p className="dl-r3-wallet-note">{s('allDues')}</p>}
    </section>
    <div className="dl-r3-tiles">{tiles.map(([id,name,hint,Icon,tone,run])=><button type="button" className="dl-r3-tile" key={id}
      data-action={id} data-tone={tone} onClick={run}><span className="dl-r3-tileicon"><Icon aria-hidden="true"/></span>
      <b>{name}</b><small>{hint}</small><ChevronRight className="dl-r3-chevron" aria-hidden="true"/></button>)}</div>
    <section className="dl-r3-home-modules" aria-label={s('modules')}>
      <BudgetCard entries={entries} through={through} language={language} open={()=>open('budget')}/>
      <HomeSummaryCard title={s('dues')} hint={s('homeDuesHint')} Icon={Users}
        metrics={[[s('receivable'),amount(totals.receivable)],[s('payable'),amount(totals.payable)]]}
        visible={dues.visible} onToggle={dues.toggle} toggleLabel={s(dues.visible?'homeHideDues':'homeShowDues')} onOpen={()=>open('people')}/>
      <HomeSummaryCard title={s('business')} hint={s('homeBusinessHint')} Icon={Store}
        metrics={[[s('businessTotalCollections'),businessAmount(collections)],[s('businessTotalExpenses'),businessAmount(expenses)]]}
        visible={business.visible} onToggle={business.toggle}
        toggleLabel={s(business.visible?'homeHideBusiness':'homeShowBusiness')} onOpen={onBusiness}/>
    </section>
  </>
}


export function R3BalanceDetails({entries,language,from,through,account}: Readonly<{
  entries:readonly Entry[]; language:Language; from:string; through:string; account:Account
}>) {
  const s = (key: Parameters<typeof shellText>[1]) => shellText(language,key)
  const values = explainWalletBalance(entries,from,through,account === 'all' ? undefined : account)
  const format = (date:string) => new Intl.DateTimeFormat(locale[language], {dateStyle:'medium',timeZone:'UTC'}).format(new Date(date))
  const accountName = account === 'all' ? {en:'All accounts',bn:'সব হিসাব',hi:'सभी खाते'}[language] : label(language,account)
  const period = from === '0001-01-01' ? s('periodEnd')+': '+format(through) : format(from)+' – '+format(through)
  const rows = [
    ['balanceBefore',values.opening],
    ...(values.cashSetup === 0n ? [] : [['balanceSetup',values.cashSetup] as const]),
    ['in',values.received],['out',values.paid],['closing',values.closing],
  ] as const
  return <section className="dl-r3-balance-details" aria-labelledby="dl-r3-balance-title">
    <h2 id="dl-r3-balance-title">{s('balanceDetails')}</h2>
    <p>{accountName} · {period}</p>
    <dl>{rows.map(([key,value]) => <div key={key}><dt>{s(key)}</dt><dd>{displayAmount(value,language)}</dd></div>)}</dl>
    <ul>{(['balanceOpeningDueHelp','balancePaymentHelp','balanceIncomeHelp','balanceBillsHelp'] as const)
      .map(key=><li key={key}>{s(key)}</li>)}</ul>
  </section>
}
