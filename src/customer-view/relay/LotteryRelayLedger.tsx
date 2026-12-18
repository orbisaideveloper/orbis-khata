import { useRef, useState } from 'react'
import { money } from '../../accounting/model'
import { inLanguage } from '../../localize'
import type { Language } from '../../i18n'
import { paymentFields, type Dataset, type Row } from './model'

type T = (bn:string, hi:string, en:string)=>string
type Day = { date:string; bills:Row[]; payments:Row[]; billed:bigint; paid:bigint; balance:bigint; commission?:bigint }
const compare = new Intl.Collator('en', {numeric:true}).compare

export function lotteryRelayDays(dataset: Dataset, through: string) {
  const accounts = new Map<Row['account'],Map<string,Day>>()
  const balances = new Map<Row['account'],bigint>()
  const ordered = dataset.rows.filter(row=>row.date<=through).sort((a,b)=>
    a.date.localeCompare(b.date) || compare(a.reference,b.reference) || a.id.localeCompare(b.id))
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

export function LotteryRelayLedger({dataset,through,language}: Readonly<{dataset:Dataset;through:string;language:Language}>) {
  const [selected,setSelected]=useState<{account:Row['account'];date:string}>()
  const [limit,setLimit]=useState(20)
  const dialog=useRef<HTMLDialogElement>(null)
  const t:T=(bn,hi,en)=>inLanguage(language,bn,hi,en)
  const {sections,balances}=lotteryRelayDays(dataset,through)
  const day=sections.find(section=>section.account===selected?.account)?.days.find(item=>item.date===selected?.date)
  const balance=t('ব্যালেন্স','शेष','Balance')
  const netBill=t('নেট বিল','नेट बिल','Net bill')
  const caption=t('লটারির লেজার','लॉटरी का खाता','Lottery ledger')
  return <section className="customer-relay-ledger" aria-label={caption}>
    <h2>{caption}</h2><p>{dataset.scope.companyName} · {dataset.scope.partyName}</p>
    {sections.length===0&&<p>{t('লেনদেন নেই।','कोई लेन-देन नहीं।','No transactions.')}</p>}
    {sections.map(({account,days})=><div className="customer-table" key={account}><table>
      <caption>{account==='receivable'?t('আপনার দিতে হবে / অগ্রিম','आपको देना है / अग्रिम','You owe / advance'):t('আপনার পাওনা / অগ্রিম','आपको मिलेगा / अग्रिम','You receive / advance')}</caption>
      <thead><tr>{[t('তারিখ','तारीख','Date'),netBill,t('নেট কমিশন','शुद्ध कमीशन','Net commission'),t('পেমেন্ট','भुगतान','Payment'),balance].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{days.slice(0,limit).map(item=><tr key={item.date}>
        <th scope="row"><button type="button" onClick={()=>{setSelected({account,date:item.date});dialog.current?.showModal()}}>{localized(compact(item.date),language)}</button></th>
        <td>{item.bills.length?moneyText(item.billed,language):'—'}</td><td>{item.commission===undefined?'—':moneyText(item.commission,language)}</td>
        <td>{item.payments.length?moneyText(item.paid,language):'—'}</td><td>{moneyText(item.balance,language)}</td>
      </tr>)}</tbody>
    </table></div>)}
    {sections.some(({days})=>days.length>limit)&&<button type="button" onClick={()=>setLimit(limit+20)}>{t('আরও তারিখ','और तारीखें','More dates')}</button>}
    {balances.map(([account,value])=><p key={account} className="receipt-balance">{t('শেষ ব্যালেন্স','अंतिम शेष','Closing balance')}: <strong>{moneyText(value,language)}</strong></p>)}
    <dialog ref={dialog} className="customer-relay-day" aria-label={t('দিনের বিস্তারিত','दिन का विवरण','Day details')} onClose={()=>setSelected(undefined)}>
      <div className="customer-relay-day-heading"><h3>{selected&&localized(compact(selected.date),language)}</h3><button type="button" onClick={()=>dialog.current?.close()}>{t('বন্ধ করুন','बंद करें','Close')}</button></div>
      {day&&<>
        {day.bills.map((row,index)=><article key={row.id}>
          {day.bills.length>1&&<h4>{t('বিল','बिल','Bill')} {localized(String(index+1),language)} <span>{moneyText(row.amount,language)}</span></h4>}
          <DayBill row={row} t={t} language={language}/>
        </article>)}
        <p className="receipt-balance"><span>{t('আজকের বিল','आज का बिल','Today’s bill')}</span> <strong>{moneyText(day.billed,language)}</strong></p>
        {day.payments.map((row,index)=><DayPayment key={row.id} row={row} number={day.payments.length>1?index+1:undefined} t={t} language={language}/>)}
        <p className="receipt-balance"><span>{t('আজ মোট পেমেন্ট','आज का कुल भुगतान','Total payments that day')}</span> <strong>{moneyText(day.paid,language)}</strong></p>
        <p className="receipt-balance"><span>{t('সেদিনের পার্থক্য','दिन का अंतर','Day difference')}</span> <strong>{moneyText(day.billed-day.paid,language)}</strong></p>
        <p className="receipt-balance"><span>{balance}</span> <strong>{moneyText(day.balance,language)}</strong></p>
      </>}
    </dialog>
  </section>
}
