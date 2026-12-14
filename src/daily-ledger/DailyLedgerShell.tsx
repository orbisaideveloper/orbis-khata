import {useState, type SubmitEvent, type ReactNode} from 'react'
import {CalendarDays, Layers} from 'lucide-react'
import type { Language } from '../i18n'
import { today } from '../accounting/model'
import { ApplicationShell, ExpandableNavigation,
  ModuleSwitcher, NavigationAction, PeriodSelector, ShellDialog } from '../module-shell/ModuleShell'
import {label, locale} from './copy'
import {validDate, type BusinessDirection, type Entry} from './journal'
import {BusinessOverview, type BusinessFilter, type BusinessRow} from './BusinessOverview'
import {r3Text,shellText} from './shell-copy'
import {periodEnd} from './shell-summary'
import {R3Header,R3Bottom,R3HomeOverview,R3MenuItem,R3BalanceDetails} from './DailyLedgerR3Chrome'
import type {LedgerPage, LedgerSection, LedgerShellLinks} from './shell-navigation'

export type LedgerLayer = 'menu'|'modules'|'month'|'range'|'receive'|'payment'|'settings'
export type LedgerContext = 'budget'|'dues'|'newDues'|'business'|'quick'
type ViewPeriod = 'month'|'day'|'range'|'all'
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
    {type==='month' ? <label>{s('selectMonth')}<input required name="start" type="month" max={max.slice(0,7)} defaultValue={period.month}/></label> : null}
    {type==='range' ? <><label>{s('periodStart')}<input required name="start" type="date" max={max} defaultValue={period.from}/></label>
      <label>{s('periodEnd')}<input required name="end" type="date" max={max} defaultValue={period.through}/></label></> : null}
    {invalid && <p role="alert">{s('invalid')}</p>}
    <button type="submit">{s('apply')}</button>
  </form>
}

export type DailyLedgerShellProps = Readonly<{
  children:ReactNode; language:Language; page:LedgerPage; section?:LedgerSection; quickEntry?:boolean; entries:readonly Entry[]|undefined
  businessRows?:readonly BusinessRow[]; businessEntry?: BusinessDirection; onBusinessEdit?:(id:string)=>void;
  onBusinessDelete?:(id:string)=>void; businessWritable?:boolean; links:LedgerShellLinks; layer:LedgerLayer|undefined; setLayer:(layer?:LedgerLayer)=>void
  open:(page:LedgerPage,section?:LedgerSection)=>void; onBack:()=>void; onHome:()=>void
  onTransaction:(direction:'receive'|'payment',context:LedgerContext)=>void; onMonth:(month:string)=>void; busy:boolean
}>

export function DailyLedgerShell({children, language, page, section, quickEntry, entries, links, layer, setLayer, open, onBack,
  onTransaction, onMonth, busy, onHome, businessRows, businessEntry, onBusinessEdit, onBusinessDelete, businessWritable}: DailyLedgerShellProps) {
  const day = today()
  const [period,setPeriod] = useState<Period>(() => ({mode:'month', month:day.slice(0,7),from:day.slice(0,7)+'-01',through:day}))
  const [viewPeriod,setViewPeriod] = useState<ViewPeriod>('month')
  const [account,setAccount] = useState<'all'|'cash'|'bank'>('all')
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
  const mainPage = !businessEntry && !quickEntry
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
  const monthText = new Intl.DateTimeFormat(locale[language],{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(period.month+'-01'))
  const homeMonthText = new Intl.DateTimeFormat(locale[language],{month:'long',timeZone:'UTC'}).format(new Date(period.month+'-01'))
  const shortDate = (date:string) => new Intl.DateTimeFormat(locale[language],{day:'2-digit',month:'2-digit',year:'2-digit',timeZone:'UTC'}).format(new Date(date))
  const modal = (title:string, content:ReactNode, drawer?:boolean) =>
    <ShellDialog key={layer} title={title} close={close} closeLabel={s('close')} drawer={drawer}>{content}</ShellDialog>
  const r3 = r3Text(language)
  const more = {en:'More options',bn:'আরও বিকল্প',hi:'और विकल्प'}[language]
  function renderLayer() {
    if(layer==='menu') return modal({en:'Menu',bn:'মেনু',hi:'मेनू'}[language],<div className="dl-r3-menu">
      <R3MenuItem target="history" name={r3[0]} run={()=>show('history')}/>
      <R3MenuItem target="budget" name={r3[1]} run={()=>show('budget')}/>
      <R3MenuItem target="people" name={r3[2]} run={()=>show('people')}/>
      <R3MenuItem target="categories" name={s('categories')} run={()=>show('categories')}/>
      <R3MenuItem target="business" name={business} run={()=>showBusiness('all')}/>
      <R3MenuItem target="bills" name={t('monthlyBills')} run={()=>show('bills')}/>
      <R3MenuItem target="reports" name={t('reportsTab')} run={()=>show('reports')}/>
      <R3MenuItem target="balances" name={accountText[language][0]} run={()=>show('balances')}/>
      <R3MenuItem target="settings" name={s('settings')} run={()=>setLayer('settings')}/>
      <R3MenuItem target="help" name={sHelp(language)} run={()=>{close();links.onHelp()}}/>
      <details className="dl-r3-more"><summary>{more}</summary><ExpandableNavigation groups={groups} common={[
        {label:sBackup(language),run:()=>{close();links.onBackup()}},
        {label:s('modules'),run:()=>setLayer('modules')},
        {label:s('receive'),run:()=>setLayer('receive')},
        {label:s('payment'),run:()=>setLayer('payment')},
      ]}/></details>
    </div>)
    if(layer==='settings') return modal(s('settings'),<>{links.settings}
      <NavigationAction action={{label:t('opening'),run:()=>show('balances')}}/></>)
    if(layer==='modules') return modal(s('modules'),links.modules.map(item=><NavigationAction key={item.id} action={{
      label:item.label+(item.id==='daily'?' ✓':''),run:()=>{close(); if(item.id!=='daily') links.onModule(item.id)}
    }}/>))
    if(layer==='month'||layer==='range') return modal(s(layer==='month'?'selectMonth':'range'),
      <DateForm type={layer} period={period} max={day} language={language} onApply={(value,end)=>{
        if(end) {setPeriod(prior=>({...prior,from:value,through:end}));onMonth(end.slice(0,7))}
        else month(value)
        if(mainPage && page==='home') {
          setPeriod(prior=>({...prior,mode:layer}))
          setViewPeriod(layer)
        }
        close()
      }}/>)
    if(layer==='receive'||layer==='payment') return modal(s(layer)+' · '+s('context'),<>
      <NavigationAction action={{label:budget,run:()=>transaction(layer,'budget'),disabled:!entries||busy}}/>
      <NavigationAction action={{label:dues,run:()=>transaction(layer,'dues'),disabled:!entries||busy}}/>
      <NavigationAction action={{label:business,run:()=>transaction(layer,'business'),disabled:!businessWritable}}/>{!businessWritable&&<p>{s('businessPending')}</p>}
    </>)
    return null
  }
  const surface = businessEntry || quickEntry ? page+'-entry' : page
  const {from,through}=homeDates(viewPeriod,period,day)
  function selectPeriod(mode:ViewPeriod) {
    if(mode==='month'||mode==='range') setLayer(mode)
    else setViewPeriod(mode)
  }
  function renderBody() {
    const isHome = mainPage && page==='home'
    const isBusiness = mainPage && page==='business'
    return <div className="dl-r3-main" lang={language}>
      {isHome && <div className="dl-r3-toolbar">
        <label className="dl-r3-pill"><CalendarDays aria-hidden="true"/><select aria-label={s('range')} value={viewPeriod}
          onChange={event=>selectPeriod(event.target.value as typeof viewPeriod)}>
          <option value="month">{s('month')}</option><option value="day">{s('today')}</option>
          <option value="range">{s('dateMode')}</option><option value="all">{accountText[language][2]}</option>
        </select></label>
        {viewPeriod==='all' && <span/>}
        {viewPeriod==='day' && <time className="dl-r3-period-date" dateTime={day}>{shortDate(day)}</time>}
        {(viewPeriod==='month'||viewPeriod==='range') && <button type="button" className="dl-r3-period" aria-haspopup="dialog" onClick={()=>setLayer(viewPeriod)}>
          {homePeriodLabel(viewPeriod,homeMonthText,shortDate,from,through)}
        </button>}
        <label className="dl-r3-pill"><Layers aria-hidden="true"/><select aria-label={accountText[language][0]} value={account}
          onChange={event=>setAccount(event.target.value as typeof account)}>
          <option value="all">{accountText[language][1]}</option><option value="cash">{t('cash')}</option><option value="bank">{t('bank')}</option>
        </select></label>
      </div>}
    {isBusiness && <PeriodSelector mode={period.mode} month={{label:s('month'),run:()=>setPeriod(p=>({...p,mode:'month'}))}}
      range={{label:s('range'),run:()=>setPeriod(p=>({...p,mode:'range'}))}}
      date={{label:s(period.mode==='month'?'selectMonth':'range'),run:()=>setLayer(period.mode)}}
      selection={period.mode==='month'?monthText:shortDate(period.from)+' – '+shortDate(period.through)}
      before={{label:s('previous'),run:()=>month(shiftMonth(period.month,-1))}}
      after={{label:s('next'),run:()=>month(shiftMonth(period.month,1)),disabled:period.month===day.slice(0,7)}}
      today={<>{s('today')} · <time dateTime={day}>{shortDate(day)}</time></>}
      switcher={<ModuleSwitcher action={{label:s('modules'),run:()=>setLayer('modules')}}/>}/>}
    {isHome && entries && <R3HomeOverview entries={entries} language={language} from={from} through={through} currentDay={day} account={account} open={show}
      onBusiness={()=>showBusiness('all')} onReceive={()=>transaction('receive','quick')} onPayment={()=>transaction('payment','quick')} today={()=>show('history','today')}/>}
    {isBusiness && <BusinessOverview key={period.mode+period.month+period.from+period.through} language={language}
      onReceive={businessWritable ? ()=>transaction('receive','business') : undefined}
      onPayment={businessWritable ? ()=>transaction('payment','business') : undefined}
      onEdit={onBusinessEdit} onDelete={onBusinessDelete}
      businessRows={businessRows} filter={businessFilter} onFilter={setBusinessFilter} from={period.mode==='month'?period.month+'-01':period.from}
      through={period.mode==='month'?periodEnd(period.month,day):period.through}/>}
    {mainPage && page==='balances' && section==='balanceDetails' && entries &&
      <R3BalanceDetails entries={entries} language={language} from={from} through={through} account={account}/>}
    {children}
    </div>
  }
  return <ApplicationShell page={surface} appearance="dl-r3" header={<R3Header language={language}
    onMenu={()=>{if(!busy&&!businessEntry)setLayer('menu')}} onBack={onBack}/>}
    bottom={<R3Bottom language={language} page={quickEntry?'history':page} inactive={busy||Boolean(businessEntry)} home={home} open={show}/>} layer={renderLayer()}>
    {renderBody()}
  </ApplicationShell>
}

function homeDates(view:ViewPeriod,period:Period,day:string) {
  if (view==='month') return {from:period.month+'-01',through:periodEnd(period.month,day)}
  if (view==='range') return {from:period.from,through:period.through}
  if (view==='day') return {from:day,through:day}
  return {from:'0001-01-01',through:day}
}
function homePeriodLabel(view:'month'|'range',month:string,shortDate:(date:string)=>string,from:string,through:string) {
  if(view==='month') return month
  return shortDate(from)+' – '+shortDate(through)
}
const sBackup = (language:Language) => ({bn:'ব্যাকআপ ও রিস্টোর',en:'Backup & Restore',hi:'बैकअप और बहाली'})[language]
const sHelp = (language:Language) => ({bn:'সহায়তা ও টিউটোরিয়াল',en:'Help & Tutorials',hi:'सहायता और ट्यूटोरियल'})[language]
const accountText = {en:['Accounts','All accounts','All time'],bn:['হিসাব','সব হিসাব','সব সময়'],hi:['खाते','सभी खाते','सभी समय']} as const
