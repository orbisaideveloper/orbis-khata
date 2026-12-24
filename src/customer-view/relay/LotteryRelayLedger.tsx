import { useRef, useState } from 'react'
import { money } from '../../accounting/model'
import { inLanguage } from '../../localize'
import type { Language } from '../../i18n'
import { paymentFields, type Dataset, type Row } from './model'
import { reservePdfWindow } from '../../native/open-document'
import '../recent-lottery-statement.css'

type T = (bn:string, hi:string, en:string)=>string
type Day = { date:string; bills:Row[]; payments:Row[]; billed:bigint; paid:bigint; balance:bigint; commission?:bigint }
type OwnerView = Readonly<{from?:string; times?:Readonly<Record<string,string>>; onOpenDate?:(date:string)=>void}>
const customerWindow = 20
function lotteryStatementFrom(through:string,days:number) {
  const date=new Date(through+'T00:00:00Z')
  date.setUTCDate(date.getUTCDate()-days+1)
  return date.toISOString().slice(0,10)
}
const compare = new Intl.Collator('en', {numeric:true}).compare

export function lotteryRelayDays(dataset: Dataset, through: string) {
  const accounts = new Map<Row['account'],Map<string,Day>>()
  const balances = new Map<Row['account'],bigint>()
  const ordered = dataset.rows.filter(row=>row.date<=through).sort((a,b)=>
    a.date.localeCompare(b.date) || Number(b.kind==='opening')-Number(a.kind==='opening') || compare(a.reference,b.reference) || a.id.localeCompare(b.id))
  for (const row of ordered) {
    const balance=(balances.get(row.account)??0n)+BigInt(row.amount)
    balances.set(row.account,balance)
    if (row.kind==='opening') continue
    const days=accounts.get(row.account)??new Map<string,Day>()
    accounts.set(row.account,days)
    const day=days.get(row.date)??{date:row.date,bills:[],payments:[],billed:0n,paid:0n,balance:0n}
    day.balance=balance
    if (row.kind==='payment') {
      day.payments.push(row)
      day.paid-=BigInt(row.amount)
    } else {
      day.bills.push(row)
      day.billed+=BigInt(row.amount)
      const detail=row.lotteryDetail
      if (detail&&'bill' in detail&&detail.bill.commission!==undefined&&detail.bill.tds!==undefined) {
        day.commission=(day.commission??0n)+BigInt(detail.bill.commission)-BigInt(detail.bill.tds)
      }
    }
    days.set(row.date,day)
  }
  return {
    sections:[...accounts].map(([account, days])=>({account,days:[...days.values()].reverse()})),
    balances:[...balances],
  }
}
const compact=(date:string)=>date.slice(8,10)+'/'+date.slice(5,7)+'/'+date.slice(2,4)
const localized=(v:string,language:Language)=>language==='bn'?v.replace(/\d/gu,n=>'০১২৩৪৫৬৭৮৯'[Number(n)]):v
const moneyText=(n:bigint|string,language:Language)=>localized(money(String(n)),language)

function DayBill({row,t,language}: Readonly<{row:Row;t:T;language:Language}>) {
  const source=row.lotteryDetail
  const bill=source&&'bill' in source?source.bill:undefined
  if (!bill) return <p>{t('এই কপিতে বিলের বিস্তারিত নেই।','इस प्रति में बिल का विवरण नहीं है।','Bill breakdown is unavailable in this copy.')}</p>
  const fields = [
    ['quantity',t('দেওয়া টিকিট','भेजे गए टिकट','Tickets dispatched')],
    ['returned',t('ফেরত টিকিট','वापस टिकट','Tickets returned')],
    ['netQuantity',t('নেট টিকিট','नेट टिकट','Net tickets')],
    ['rate',t('দর','दर','Rate')],
    ['gross',t('মোট মূল্য','कुल मूल्य','Gross amount')],
    ['commission',t('কমিশন','कमीशन','Commission')],
    ['tds','TDS'],
  ] as const
  return <dl>{fields.map(([key,label])=>{
    const value=bill[key]
    return value===undefined?null:<div key={key}><dt>{label}</dt><dd>{key==='quantity'||key==='returned'||key==='netQuantity'?localized(value,language):moneyText(value,language)}</dd></div>
  })}
  {bill.commission!==undefined&&bill.tds!==undefined&&<div><dt>{t('নেট কমিশন','शुद्ध कमीशन','Net commission')}</dt><dd>{moneyText(BigInt(bill.commission)-BigInt(bill.tds),language)}</dd></div>}
  </dl>
}

function DayPayment({row,number,t,language}: Readonly<{row:Row;number?:number;t:T;language:Language}>) {
  const source=row.lotteryDetail
  const split=source&&'payment' in source?source.payment:undefined
  const names=[t('ক্যাশ','नकद','Cash'),t('ব্যাংক','बैंक','Bank'),'PWD','UPI',t('চেক','चेक','Cheque')]
  return <article>
    <h4>{t('পেমেন্ট','भुगतान','Payment')}{number===undefined?'':' '+localized(String(number),language)} <span>{moneyText(-BigInt(row.amount),language)}</span></h4>
    {split?<dl>{paymentFields.map((key,i)=>{
      const value=split[key]
      return !value||BigInt(value)===0n?null:<div key={key}><dt>{names[i]}</dt><dd>{moneyText(value,language)}</dd></div>
    })}</dl>:<p>{t('এই কপিতে পেমেন্টের মাধ্যম নেই।','इस प्रति में भुगतान का माध्यम नहीं है।','Payment methods are unavailable in this copy.')}</p>}
  </article>
}

function statementPeriod(owner:OwnerView|undefined,through:string,language:Language,t:T) {
  if (!owner) return t('শেষ ২০ দিনের হিসাব','पिछले २० दिनों का विवरण','Last 20 days')
  const end=compact(through)
  const start=owner.from
  if (!start || start==='0001-01-01') {
    return t('এই তারিখ পর্যন্ত সব হিসাব','इस तारीख तक सभी लेन-देन','All entries through')+' '+localized(end,language)
  }
  return localized(start===through?end:compact(start)+' – '+end,language)
}

export function LotteryRelayLedger({dataset,through,language,owner}: Readonly<{dataset:Dataset;through:string;language:Language;owner?:OwnerView}>) {
  const [selected,setSelected]=useState<{account:Row['account'];date:string}>()
  const [limit,setLimit]=useState(customerWindow)
  const dialog=useRef<HTMLDialogElement>(null)
  const exporting=useRef(false)
  const [pdfFailed,setPdfFailed]=useState(false)
  const t:T=(bn,hi,en)=>inLanguage(language,bn,hi,en)
  const {sections,balances}=lotteryRelayDays(dataset,through)
  const from=owner?owner.from??'0001-01-01':lotteryStatementFrom(through,customerWindow)
  // Restrict the dates shown, not the input used to carry earlier balances forward.
  const visible=sections.map(section=>({...section,days:section.days.filter(item=>item.date>=from)}))
  const day=visible.find(section=>section.account===selected?.account)?.days.find(item=>item.date===selected?.date)
  const ownerTime=(row:Row)=>{
    const timestamp=owner?.times?.[row.id]
    if(!timestamp?.includes('T')) return null
    const date=new Date(timestamp)
    if(Number.isNaN(date.getTime())) return null
    return <time className="customer-relay-local-time" dateTime={timestamp}>{new Intl.DateTimeFormat(language+'-IN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'}).format(date)} IST</time>
  }
  const balance=t('ব্যালেন্স','शेष','Balance')
  const netBill=t('নেট বিল','नेट बिल','Net bill')
  const caption=t('লটারির লেজার','लॉटरी का खाता','Lottery ledger')
  const accountText=(account:Row['account'])=>account==='receivable'
    ?t('দিতে হবে / অগ্রিম','देना है / अग्रिम','Due / advance')
    :t('পাওনা / অগ্রিম','पाना है / अग्रिम','Receivable / advance')
  const headings=[t('তারিখ','तारीख','Date'),netBill,t('নেট কমিশন','शुद्ध कमीशन','Net commission'),t('পেমেন্ট','भुगतान','Payment'),balance]
  const closing=t('শেষ ব্যালেন্স','अंतिम शेष','Closing balance')
  function dayAmounts(item:Day) {
    return [item.bills.length?moneyText(item.billed,language):'—',
      item.commission===undefined?'—':moneyText(item.commission,language),
      item.payments.length?moneyText(item.paid,language):'—',moneyText(item.balance,language)]
  }
  async function savePdf() {
    if (exporting.current) return
    exporting.current=true
    setPdfFailed(false)
    const target=reservePdfWindow()
    try {
      const {exportLedger}=await import('../../accounting/ledger-export')
      const showAccount=visible.length>1
      const rows=visible.flatMap(({account,days})=>days.map(item=>[
        ...(showAccount?[accountText(account)]:[]),localized(compact(item.date),language),...dayAmounts(item),
      ]))
      const exportFrom=from==='0001-01-01' ? dataset.rows.reduce((first,{date})=>date<first?date:first,through) : from
      const result=await exportLedger({
        name:dataset.scope.partyName,
        statementHeading:{issuer:dataset.scope.companyName,partyLabel:caption},
        from:localized(compact(exportFrom),language),
        to:localized(compact(through),language),
        headings:[...(showAccount?[t('হিসাব','खाता','Account')]:[]),...headings],
        rows,totals:balances.flatMap(([account,value])=>[showAccount?closing+' · '+accountText(account):closing,moneyText(value,language)]),
        numberedA4:true,landscape:true,
      },'pdf',target)
      if(result==='no-viewer')setPdfFailed(true)
    } catch {
      target?.close()
      setPdfFailed(true)
    } finally {exporting.current=false}
  }
  return <section className="customer-relay-ledger" aria-label={caption}>
    <header className="customer-relay-statement-heading">
      <div><h2>{caption}</h2><p>{dataset.scope.companyName} · {dataset.scope.partyName}</p></div>
      <button type="button" onClick={()=>{void savePdf()}}>{t('PDF সংরক্ষণ করুন','PDF सहेजें','Save PDF')}</button>
    </header>
    {pdfFailed&&<p role="alert">{t('PDF খোলা যায়নি।','PDF नहीं खुल सका।','PDF could not be opened.')}</p>}
    <p className="customer-relay-period">{statementPeriod(owner,through,language,t)}</p>
    {!visible.some(section=>section.days.length>0)&&<p>{t('এই সময়ে লেনদেন নেই।','इस अवधि में कोई लेन-देन नहीं।','No transactions in this period.')}</p>}
    {visible.filter(({days})=>days.length>0).map(({account,days})=><div className="customer-table" key={account}><table>
      <caption>{accountText(account)}</caption>
      <thead><tr>{headings.map((label,index)=><th key={label} scope="col" aria-label={label}>
        {index===2&&language==='en'?<abbr title={label}>Net comm.</abbr>:label}
      </th>)}</tr></thead>
      <tbody>{(owner?days.slice(0,limit):days).map(item=><tr key={item.date}>
        <th scope="row"><button type="button" onClick={()=>{if(owner?.onOpenDate){owner.onOpenDate(item.date);return}setSelected({account,date:item.date});dialog.current?.showModal()}}>{localized(compact(item.date),language)}</button></th>
        {dayAmounts(item).map((value,index)=><td key={headings[index]}>{value}</td>)}
      </tr>)}</tbody>
    </table></div>)}
    {owner&&visible.some(({days})=>days.length>limit)&&<button type="button" onClick={()=>setLimit(limit+customerWindow)}>{t('আরও তারিখ','और तारीखें','More dates')}</button>}
    {balances.map(([account,value])=><p key={account} className="receipt-balance customer-relay-closing">{closing}: <strong>{moneyText(value,language)}</strong></p>)}
    <dialog ref={dialog} className="customer-relay-day" aria-label={t('দিনের বিস্তারিত','दिन का विवरण','Day details')} onClose={()=>setSelected(undefined)}>
      <div className="customer-relay-day-heading"><h3>{selected&&localized(compact(selected.date),language)}</h3><button type="button" onClick={()=>dialog.current?.close()}>{t('বন্ধ করুন','बंद करें','Close')}</button></div>
      {day&&<>
        {day.bills.map((row,index)=><article key={row.id}>
          {day.bills.length>1&&<h4>{t('বিল','बिल','Bill')} {localized(String(index+1),language)} <span>{moneyText(row.amount,language)}</span></h4>}
          {ownerTime(row)}<DayBill row={row} t={t} language={language}/>
        </article>)}
        <p className="receipt-balance"><span>{t('আজকের বিল','आज का बिल','Today’s bill')}</span> <strong>{moneyText(day.billed,language)}</strong></p>
        {day.payments.map((row,index)=><div className="customer-relay-payment" key={row.id}>
          <DayPayment row={row} number={day.payments.length>1?index+1:undefined} t={t} language={language}/>{ownerTime(row)}
        </div>)}
        <p className="receipt-balance"><span>{t('আজ মোট পেমেন্ট','आज का कुल भुगतान','Total payments that day')}</span> <strong>{moneyText(day.paid,language)}</strong></p>
        <p className="receipt-balance"><span>{t('সেদিনের পার্থক্য','दिन का अंतर','Day difference')}</span> <strong>{moneyText(day.billed-day.paid,language)}</strong></p>
        <p className="receipt-balance"><span>{balance}</span> <strong>{moneyText(day.balance,language)}</strong></p>
      </>}
    </dialog>
  </section>
}
