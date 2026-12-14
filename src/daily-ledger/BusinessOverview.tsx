import { TransactionPages } from './TransactionPages'
import {useId, useState} from 'react'
import {Pencil, Trash2} from 'lucide-react'
import {businessText} from './business-copy'
import type {Language} from '../i18n'
import {SummaryMetrics} from '../module-shell/ModuleShell'
import {displayAmount, locale} from './copy'
import {shellText} from './shell-copy'
import './business-overview.css'

export type BusinessFilter = 'all'|'collection'|'expense'
export type BusinessRow = Readonly<{
  id:string; date:string; order?:number; name:string; kind:Exclude<BusinessFilter,'all'>; minor:bigint
  category?:string; subcategory?:string; note?:string; reference?:string
}>
type Copy = (key:Parameters<typeof shellText>[1])=>string
const filters = {all:'businessAll',collection:'collections',expense:'expenses'} as const
function tone(value: bigint) {
  if (value === 0n) return undefined
  return value > 0n ? 'green' : 'red'
}
const amount = (value:bigint, language:Language) => displayAmount(value,language).replace(/\.00$/u,'')

function BusinessDetails({row, date, language, copy, close, id, onEdit, onDelete}:Readonly<{
  row:BusinessRow; date:string; language:Language; copy:Copy; close:()=>void; id:string; onEdit?:()=>void; onDelete?:()=>void
}>) {
  const details = [
    [copy('businessDate'),date],[copy('businessParty'),row.name],
    [copy('businessType'),copy(row.kind==='collection'?'businessCollection':'businessExpense')],
    [copy('businessAmount'),amount(row.kind==='expense'?-row.minor:row.minor,language)],
    [copy('businessCategory'),row.category],[copy('businessSubcategory'),row.subcategory],
    [copy('businessNote'),row.note],[copy('businessReference'),row.reference],
  ]
  return <div className="dl-business-details" id={id}>
    <div className="dl-business-detail-head"><strong>{copy('businessDetails')}</strong>
      <button type="button" aria-label={copy('close')} onClick={close}>×</button></div>
    <dl>{details.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'—'}</dd></div>)}</dl>
    {(onEdit || onDelete) && <div className="dl-business-detail-actions">
      {onEdit && <button type="button" aria-label={businessText(language,'edit')} onClick={onEdit}><Pencil size={17} aria-hidden="true"/></button>}
      {onDelete && <button type="button" aria-label={businessText(language,'delete')} onClick={onDelete}><Trash2 size={17} aria-hidden="true"/></button>}
    </div>}
  </div>
}

export function BusinessOverview({language, filter, onFilter, from, through, businessRows, onReceive, onPayment, onEdit, onDelete}:Readonly<{
  language:Language; filter:BusinessFilter; onFilter:(value:BusinessFilter)=>void
  from:string; through:string; businessRows?:readonly BusinessRow[]; onReceive?:()=>void; onPayment?:()=>void; onEdit?:(id:string)=>void; onDelete?:(id:string)=>void
}>) {
  const [expanded,setExpanded]=useState<string>()
  const detailId=useId()
  const s:Copy = key=>shellText(language,key)
  const period = businessRows?.filter(row=>row.date>=from && row.date<=through)
  const collections = period?.reduce((sum,row)=>row.kind==='collection'?sum+row.minor:sum,0n)
  const expenses = period?.reduce((sum,row)=>row.kind==='expense'?sum+row.minor:sum,0n)
  const net = collections===undefined || expenses===undefined ? undefined : collections-expenses
  const show = (value:bigint|undefined) => value===undefined ? '—' : amount(value,language)
  const date = new Intl.DateTimeFormat(locale[language],{day:'2-digit',month:'2-digit',year:'2-digit',timeZone:'UTC'})
  const visible = period?.filter(row=>filter==='all'||row.kind===filter).sort((a,b)=>b.date.localeCompare(a.date) ||
    (a.order!==undefined&&b.order!==undefined?a.order-b.order:a.id.localeCompare(b.id,'en')))
  return <section className="dl-business" aria-label={s('businessOverview')}>
    <SummaryMetrics cash={{label:s(net!==undefined&&net<0n?'businessLoss':'businessProfit'),value:show(net),tone:net===undefined?undefined:tone(net)}} metrics={[
      {label:s('businessTotalCollections'),value:show(collections),symbol:'receive',tone:collections===undefined?undefined:'green'},
      {label:s('businessTotalExpenses'),value:show(expenses),symbol:'payment'},
    ]}/>
    <div className="dl-business-actions">
      <button type="button" data-tone="green" disabled={!onReceive} onClick={onReceive}>+ {s('businessCollection')}</button>
      <button type="button" disabled={!onPayment} onClick={onPayment}>+ {s('businessExpense')}</button>
    </div>
    <fieldset className="dl-business-filter-group" aria-label={s('businessFilter')}>
      <div className="ms-seg dl-business-filter">
        {(Object.keys(filters) as BusinessFilter[]).map(value=><button key={value} type="button" aria-pressed={filter===value}
          onClick={()=>{setExpanded(undefined);onFilter(value)}}>{s(filters[value])}</button>)}
      </div>
    </fieldset>
    <div className="dl-business-row dl-business-columns"><span>{s('businessDate')}</span><span>{s('businessName')}</span><span>{s('businessAmount')}</span></div>
    <TransactionPages key={from+through+filter} rows={visible ?? []} language={language}>{shown => shown.map(row=>{
      const open=expanded===row.id
      const day=date.format(new Date(row.date))
      const signed=row.kind==='expense'?-row.minor:row.minor
      return <div key={row.id}>
        <button type="button" className="dl-business-row" id={open?detailId+'-row':undefined} aria-expanded={open} aria-controls={open?detailId:undefined}
          onClick={()=>setExpanded(open?undefined:row.id)}>
          <time dateTime={row.date}>{day}</time><span className="dl-business-name">{row.name}</span>
          <strong data-tone={tone(signed)}>{amount(signed,language)}</strong><span aria-hidden="true">{open?'⌃':'›'}</span>
        </button>
        {open&&<BusinessDetails id={detailId} row={row} date={day} language={language} copy={s}
          onEdit={onEdit && (()=>onEdit(row.id))} onDelete={onDelete && (()=>onDelete(row.id))}
          close={()=>{document.getElementById(detailId+'-row')?.focus();setExpanded(undefined)}}/>}
      </div>
    })}</TransactionPages>
    {!visible?.length && <p className="ms-business-note">{s(visible?'businessEmpty':'businessPending')}</p>}
  </section>
}
