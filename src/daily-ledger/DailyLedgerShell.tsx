import {useState, type SubmitEvent, type ReactNode} from 'react'
import type { Language } from '../i18n'
import { today } from '../accounting/model'
import { ApplicationShell, BottomShortcuts, ExpandableNavigation, ModuleCard, ModuleHeader,
  ModuleSwitcher, NavigationAction, PeriodSelector, ShellDialog, SummaryMetrics, type Metric } from '../module-shell/ModuleShell'
import {displayAmount, label, locale} from './copy'
import {validDate, type BusinessDirection, type Entry} from './journal'
import {BusinessOverview, type BusinessFilter, type BusinessRow} from './BusinessOverview'
import {shellText} from './shell-copy'
import {periodEnd, shellSummary} from './shell-summary'
import type {LedgerPage, LedgerSection, LedgerShellLinks} from './shell-navigation'

export type LedgerLayer = 'menu'|'modules'|'month'|'range'|'receive'|'payment'|'settings'
export type LedgerContext = 'budget'|'dues'|'newDues'|'business'
type Period = Readonly<{mode:'month'|'range'; month:string; from:string; through:string}>

function shiftMonth(value:string, offset:number) {
  const d = new Date(value+'-01T12:00:00Z')
  d.setUTCMonth(d.getUTCMonth()+offset)
  return d.toISOString().slice(0,7)
}

function DateForm({type, period, max, language, onApply}: Readonly<{
  type:'month'|'range'; period:Period; max:string; language:Language; onApply:(from:string,through?:string)=>void
}>) {
  const [invalid, setInvalid] = useState(false)
  const t = (key: Parameters<typeof label>[1]) => label(language,key)
  const s = (key: Parameters<typeof shellText>[1]) => shellText(language,key)
  function apply(event:SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const value = data.get('start')
    if(type==='month') {
      if(typeof value === 'string' && validDate(value+'-01') && value<=max.slice(0,7)) onApply(value)
      else setInvalid(true)
      return
    }
    const end = data.get('end')
    if(typeof value === 'string' && typeof end === 'string' && validDate(value) && validDate(end) && value<=end && end<=max) onApply(value,end)
    else setInvalid(true)
  }
  return <form onSubmit={apply}>
    {type==='month' ? <label>{s('selectMonth')}<input required name="start" type="month" max={max.slice(0,7)} defaultValue={period.month}/></label>
    : <><label>{t('from')}<input required name="start" type="date" max={max} defaultValue={period.from}/></label>
      <label>{t('to')}<input required name="end" type="date" max={max} defaultValue={period.through}/></label></>}
    {invalid && <p role="alert">{s('invalid')}</p>}
    <button type="submit">{s('apply')}</button>
  </form>
}

export type DailyLedgerShellProps = Readonly<{
  children:ReactNode; language:Language; page:LedgerPage; entries:readonly Entry[]|undefined
  businessRows?:readonly BusinessRow[]; businessEntry?: BusinessDirection; onBusinessEdit?:(id:string)=>void;
  onBusinessDelete?:(id:string)=>void; businessWritable?:boolean; links:LedgerShellLinks; layer:LedgerLayer|undefined; setLayer:(layer?:LedgerLayer)=>void
  open:(page:LedgerPage,section?:LedgerSection)=>void; onBack:()=>void; onHome:()=>void
  onTransaction:(direction:'receive'|'payment',context:LedgerContext)=>void; onMonth:(month:string)=>void; busy:boolean
}>

export function DailyLedgerShell({children, language, page, entries, links, layer, setLayer, open, onBack,
  onTransaction, onMonth, busy, onHome, businessRows, businessEntry, onBusinessEdit, onBusinessDelete, businessWritable}: DailyLedgerShellProps) {
  const day = today()
  const [period,setPeriod] = useState<Period>(() => ({mode:'month', month:day.slice(0,7),from:day.slice(0,7)+'-01',through:day}))
  const [businessFilter,setBusinessFilter] = useState<BusinessFilter>('all')
  const s = (key: Parameters<typeof shellText>[1]) => shellText(language,key)
  const t = (key: Parameters<typeof label>[1]) => label(language,key)
  const close = () => setLayer()
  const home = () => { close(); onHome() }
  function show(target:LedgerPage, section?:LedgerSection) { close(); open(target,section) }
  function showBusiness(filter:BusinessFilter) {
    setBusinessFilter(filter)
    show('business')
  }
  function month(value:string) {
    if(value<=day.slice(0,7) && validDate(value+'-01')) {
      setPeriod(prior=>({...prior,month:value}))
      onMonth(value)
    }
  }
  function transaction(direction:'receive'|'payment',context:LedgerContext) {
    if(!entries || busy) return
    close()
    onTransaction(direction,context)
  }
  const businessShortcuts = Boolean(businessEntry || (page === 'business' && businessWritable))
  const bottomTransaction = (direction:BusinessDirection) =>
    businessShortcuts ? transaction(direction,'business') : setLayer(direction)
  const mainPage = !businessEntry
  const budget = s('budget'), dues = s('dues'), business = s('business')
  const groups = [
    { label:budget, actions:[
      {label:s('overview'),run:()=>show('budget')},
      {label:s('income'),run:()=>transaction('receive','budget')},
      {label:s('expenses'),run:()=>transaction('payment','budget')},
      {label:s('categories'),run:()=>show('categories')},
      {label:t('monthlyBills'),run:()=>show('bills')},
      {label:t('savingsTitle'),run:()=>show('savings')},
      {label:s('history'),run:()=>show('history')},
    ]},
    { label:dues, actions:[
      {label:s('receivables'),run:()=>show('people','receivable')},
      {label:s('payables'),run:()=>show('people','payable')},
      {label:t('peopleTab'),run:()=>show('people')},
      {label:s('recvPayment'),run:()=>transaction('receive','dues')},
      {label:s('makePayment'),run:()=>transaction('payment','dues')},
      {label:s('history'),run:()=>show('history','duesHistory')},
    ]},
    {label:business,actions:[
      {label:s('businessOverview'),run:()=>showBusiness('all')},
      {label:s('collections'),run:()=>showBusiness('collection')},
      {label:s('expenses'),run:()=>showBusiness('expense')},
      {label:s('history'),run:()=>showBusiness('all')},
      {label:s('statement'),run:close,disabled:true},
    ]},
  ]
  const common = [
    {label:t('reportsTab'),run:()=>show('reports')},
    {label:sBackup(language),run:()=>{close();links.onBackup()}},
    {label:s('settings'),run:()=>setLayer('settings')},
    {label:sHelp(language),run:()=>{close();links.onHelp()}},
  ]
  const monthText = new Intl.DateTimeFormat(locale[language],{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(period.month+'-01'))
  const shortDate = (date:string) => new Intl.DateTimeFormat(locale[language],{day:'2-digit',month:'2-digit',year:'2-digit',timeZone:'UTC'}).format(new Date(date))
  const modal = (title:string, content:ReactNode, drawer?:boolean) =>
    <ShellDialog key={layer} title={title} close={close} closeLabel={s('close')} drawer={drawer}>{content}</ShellDialog>
  const pageTitle = ({budget, people:dues, business, reports:t('reportsTab'), bills:t('monthlyBills'), history:t('allHistory'),
    savings:t('savingsTitle'), categories:s('categories'), balances:t('opening')})[page as Exclude<LedgerPage,'home'>] ?? 'ORBIS '+t('title')
  let layerContent:ReactNode
  if(layer==='menu') layerContent=modal(t('title'),<ExpandableNavigation groups={groups} common={common}/>,true)
  if(layer==='settings') layerContent=modal(s('settings'),<>{links.settings}
    <NavigationAction action={{label:t('opening'),run:()=>show('balances')}}/></>)
  if(layer==='modules') layerContent=modal(s('modules'),links.modules.map(item=><NavigationAction key={item.id} action={{
    label:item.label+(item.id==='daily'?' ✓':''),run:()=>{close(); if(item.id!=='daily') links.onModule(item.id)}
  }}/>))
  if(layer==='month'||layer==='range') layerContent=modal(s(layer==='month'?'selectMonth':'range'),
    <DateForm type={layer} period={period} max={day} language={language} onApply={(value,end)=>{
      if(end) {setPeriod(prior=>({...prior,from:value,through:end}));onMonth(end.slice(0,7))}
      else month(value)
      close()
    }}/>)
  if(layer==='receive'||layer==='payment') layerContent=modal(s(layer)+' · '+s('context'),<>
    <NavigationAction action={{label:budget,run:()=>transaction(layer,'budget')}}/>
    <NavigationAction action={{label:dues,run:()=>transaction(layer,'dues')}}/>
    <NavigationAction action={{label:business,run:()=>transaction(layer,'business'),disabled:!businessWritable}}/>{!businessWritable&&<p>{s('businessPending')}</p>}
  </>)
  const surface = businessEntry ? {id:page+'-entry', title:s(businessEntry)} : {id:page,title:pageTitle}
  return <ApplicationShell page={surface.id} header={<ModuleHeader title={surface.title} menu={{label:s('menu'),run:()=>{if(!busy&&!businessEntry)setLayer('menu')}}} back={{label:s('back'),run:onBack}}/>}
    bottom={<BottomShortcuts label={s('shortcuts')} inactive={busy} actions={[
      {icon:'home',label:t('homeTab'),current:page==='home',run:home},
      {icon:'receive',label:s('receive'),run:()=>bottomTransaction('receive'),current:businessEntry==='receive',disabled:!entries},
      {icon:'payment',label:s('payment'),run:()=>bottomTransaction('payment'),current:businessEntry==='payment',disabled:!entries},
      {icon:'reports',label:t('reportsTab'),current:page==='reports',run:()=>show('reports'),disabled:!entries},
    ]}/>} layer={layerContent}>
    {mainPage && hasPeriod(page) && <PeriodSelector mode={period.mode} month={{label:s('month'),run:()=>setPeriod(p=>({...p,mode:'month'}))}}
      range={{label:s('range'),run:()=>setPeriod(p=>({...p,mode:'range'}))}}
      date={{label:s(period.mode==='month'?'selectMonth':'range'),run:()=>setLayer(period.mode)}}
      selection={period.mode==='month'?monthText:shortDate(period.from)+' – '+shortDate(period.through)}
      before={{label:s('previous'),run:()=>month(shiftMonth(period.month,-1))}}
      after={{label:s('next'),run:()=>month(shiftMonth(period.month,1)),disabled:period.month===day.slice(0,7)}}
      today={<>{s('today')} · <time dateTime={day}>{shortDate(day)}</time></>}
      switcher={<ModuleSwitcher action={{label:s('modules'),run:()=>setLayer('modules')}}/>}/>}
    {mainPage && page==='home' && entries && <ShellOverview entries={entries} language={language} period={period} day={day} businessRows={businessRows} open={target=>{if(target==='business') showBusiness('all'); else show(target)}}/>}
    {mainPage && page==='business' && <BusinessOverview key={period.mode+period.month+period.from+period.through} language={language}
      onReceive={businessWritable ? ()=>transaction('receive','business') : undefined}
      onPayment={businessWritable ? ()=>transaction('payment','business') : undefined}
      onEdit={onBusinessEdit} onDelete={onBusinessDelete}
      businessRows={businessRows} filter={businessFilter} onFilter={setBusinessFilter} from={period.mode==='month'?period.month+'-01':period.from}
      through={period.mode==='month'?periodEnd(period.month,day):period.through}/>}
    {children}
  </ApplicationShell>
}

const hasPeriod = (page:LedgerPage) => page==='home' || page==='business'
const sBackup = (language:Language) => ({bn:'ব্যাকআপ ও রিস্টোর',en:'Backup & Restore',hi:'बैकअप और बहाली'})[language]
const sHelp = (language:Language) => ({bn:'সহায়তা ও টিউটোরিয়াল',en:'Help & Tutorials',hi:'सहायता और ट्यूटोरियल'})[language]
function ShellOverview({entries,language,period,day,open,businessRows}:Readonly<{
  entries:readonly Entry[];language:Language;period:Period;day:string;businessRows?:readonly BusinessRow[];open:(page:LedgerPage)=>void
}>) {
  const s = (key: Parameters<typeof shellText>[1]) => shellText(language,key)
  const from = period.mode==='month'?period.month+'-01':period.from
  const through = period.mode==='month'?periodEnd(period.month,day):period.through
  const totals=shellSummary(entries,from,through)
  const personal=shellSummary(entries.filter(({command})=>command.kind!=='businessCash'),from,through)
  const businessPeriod = businessRows?.filter(row => row.date >= from && row.date <= through)
  const collections = businessPeriod?.reduce((sum,row)=>row.kind==='collection'?sum+row.minor:sum,0n)
  const expenses = businessPeriod?.reduce((sum,row)=>row.kind==='expense'?sum+row.minor:sum,0n)
  const businessAmounts = [collections, expenses, collections===undefined||expenses===undefined?undefined:collections-expenses]
  const metric=(label:string,value:bigint,tone?:Metric['tone'],symbol?:Metric['symbol']):Metric=>({label,value:displayAmount(value,language),tone,symbol})
  const receivable=metric(s('receivable'),totals.receivable,'green','＋')
  const payable=metric(s('payable'),totals.payable,'red','−')
  return <>
    <SummaryMetrics cash={metric(s('cash'),totals.cash)} metrics={[
      metric(s('in'),totals.income,'green','receive'),metric(s('out'),totals.expense,undefined,'payment'),receivable,payable,
    ]}/>
    <ModuleCard title={s('budget')} icon="budget" onOpen={()=>open('budget')}
      stats={[metric(s('income'),personal.income),metric(s('expenses'),personal.expense),metric(s('balance'),personal.income-personal.expense,'green')]}/>
    <ModuleCard title={s('dues')} icon="dues" onOpen={()=>open('people')} stats={[receivable,payable]}/>
    <ModuleCard title={s('business')} icon="business" onOpen={()=>open('business')}
      stats={(['collections','expenses','surplus'] as const).map((key,index)=>({label:s(key),value:businessAmounts[index]===undefined?'—':displayAmount(businessAmounts[index],language)}))}/>
  </>
}
