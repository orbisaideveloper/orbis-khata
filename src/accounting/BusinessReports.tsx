import { LedgerDocumentActions } from '../daily-ledger/LedgerDocumentActions';
import type { LedgerExport } from './ledger-export';
import {useBooksBack} from '../books-navigation';
import {useState} from 'react';
import type {Language} from '../i18n';
import {inLanguage} from '../localize';
import {ProfitSummary} from './ProfitSummary';
import {useBusinessReport} from './use-business-report';
import {businessReport} from './business-report';
import {money} from './model';
import {RecordDetail} from './RecordDetail';
import {ExpenseRecordDetail} from './ExpenseRecordDetail';
export function BusinessReports({company,language,from,to,version,onChanged,initial='summary'}:Readonly<{company:string;language:Language;from:string;to:string;version:number;onChanged:()=>void;initial?:'summary'|'bills'}>){
 const {data,failed,retry,productionEnabled}=useBusinessReport(company,to,version);
 const [tab,setTab]=useState<'summary'|'bills'|'payments'>(initial),[filter,setFilter]=useState('all'),[detail,setDetail]=useState<{id:string;source:'voucher'|'expense'}|null>(null);
 useBooksBack(tab!==initial && !detail,()=>{setTab(initial);setFilter('all');});
 const l=(bn:string,hi:string,en:string)=>inLanguage(language,bn,hi,en);
 const labels={sale:l('বিক্রয়','बिक्री','Sales'),purchase:l('ক্রয়','खरीद','Purchases'),expense:l('খরচ','खर्च','Expenses')};
 if(failed)return <section className="books-card"><output role="alert">{l('সম্পূর্ণ রিপোর্ট লোড হয়নি।','पूरी रिपोर्ट लोड नहीं हुई।','The complete report could not be loaded.')} <button onClick={retry}>{l('আবার চেষ্টা','फिर कोशिश','Retry')}</button></output></section>;
 if(!data)return <output className="books-card">{l('রিপোর্ট লোড হচ্ছে…','रिपोर्ट लोड हो रही है…','Loading report…')}</output>;
 const result=businessReport(data,from,to),bills=result.bills.filter(b=>filter==='all'||b.kind===filter),movements=result.movements.filter(m=>filter==='all'||filter==='expenses'&&m.id.startsWith('expense:')||filter==='in'&&BigInt(m.amount)>0n||filter==='out'&&BigInt(m.amount)<0n);
 const title=l('ব্যবসার রিপোর্ট','व्यापार रिपोर्ट','Business reports');
 const total=l('মোট','कुल','Total'), received=l('জমা','प्राप्त','In'), paid=l('দেওয়া','भुगतान','Out');
 const format=l('তারিখ','तारीख','Date'), name=l('নাম','नाम','Name'), amount=l('টাকা','राशि','Amount');
 function exportDocument():LedgerExport {
  if(tab==='bills')return {name:title+' · '+l('বিলের তালিকা','बिल सूची','Bill register'),from,to,
   headings:[format,name,l('বিল','बिल','Bill'),l('ধরন','प्रकार','Type'),amount],
   rows:bills.map(b=>[b.date,b.name,b.reference,labels[b.kind],money(b.amount)]),
   totals:[total,money(bills.reduce((sum,row)=>sum+row.amount,0n))]};
  if(tab==='payments'){
   const signed=movements.map(m=>({...m,amount:BigInt(m.amount)}));
   return {name:title+' · '+l('টাকা দেওয়া–নেওয়া','लेन-देन','Money in / out'),from,to,
    headings:[format,name,l('বিল','बिल','Bill'),l('হিসাব','खाता','Account'),received,paid],
    rows:signed.map(m=>[m.date,m.name,m.reference,m.account==='cash'?l('নগদ','नकद','Cash'):l('ব্যাংক','बैंक','Bank'),
     m.amount>0n?money(m.amount):'—',m.amount<0n?money(-m.amount):'—']),
    totals:[received+': '+money(signed.reduce((n,m)=>n+(m.amount>0n?m.amount:0n),0n)),
     paid+': '+money(signed.reduce((n,m)=>n+(m.amount<0n?-m.amount:0n),0n))]};
  }
  return {name:title,from,to,headings:[l('বিবরণ','विवरण','Description'),amount],rows:[
   [labels.sale,money(result.sales)],[labels.purchase,money(result.purchases)],[labels.expense,money(result.expense)],
   [received,money(result.received)],[paid,money(result.paid)]],
   totals:[result.complete?l('লাভ','लाभ','Profit')+': '+money(result.profit):l('লাভ অসম্পূর্ণ','लाभ अधूरा','Profit incomplete')]};
 }
 const close=()=>setDetail(null),changed=()=>{close();onChanged();};
 return <section className="books-card business-reports" aria-label={l('ব্যবসার রিপোর্ট','व्यापार रिपोर्ट','Business reports')}>
 <h2>{l('ব্যবসার রিপোর্ট','व्यापार रिपोर्ट','Business reports')}</h2><button type="button" className="report-refresh" onClick={retry}>{l('রিপোর্ট আপডেট করুন','रिपोर्ट अपडेट करें','Refresh report')}</button><p className="books-hint">{from} — {to}</p>
 <div className="report-tabs">{(['summary','bills','payments'] as const).map(key=><button key={key} aria-pressed={tab===key} onClick={()=>{setTab(key);setFilter('all');}}>{{summary:l('সারাংশ / লাভ','सारांश / लाभ','Summary / profit'),bills:l('বিলের তালিকা','बिल सूची','Bill register'),payments:l('টাকা দেওয়া–নেওয়া','लेन-देन','Money in / out')}[key]}</button>)}</div>
 {tab==='summary'&&<ReportSummary result={result} language={language} productionEnabled={productionEnabled} onDrill={(next,kind)=>{setTab(next);setFilter(kind);}}/>}
 {tab==='bills'&&<><label className="report-filter">{l('ধরন','प्रकार','Type')}<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">{l('সব বিল','सभी बिल','All bills')}</option>{(['sale','purchase','expense'] as const).map(kind=><option key={kind} value={kind}>{labels[kind]}</option>)}</select></label><p className="report-count">{l('বিলের সংখ্যা','बिल संख्या','Bill count')}: <strong>{bills.length}</strong> · {l('মোট','कुल','Total')}: <strong>{money(bills.reduce((n,b)=>n+b.amount,0n))}</strong></p><div className="report-table"><table><thead><tr><th>{l('তারিখ / বিল','तारीख / बिल','Date / bill')}</th><th>{l('নাম / ধরন','नाम / प्रकार','Name / type')}</th><th>{l('টাকা','राशि','Amount')}</th></tr></thead><tbody>{bills.map(b=><tr key={b.source+b.id}><td>{b.date}<button onClick={()=>setDetail(b)}>{b.reference||'—'}</button></td><td><button onClick={()=>setDetail(b)}>{b.name}</button><small>{labels[b.kind]}</small></td><td>{money(b.amount)}</td></tr>)}</tbody></table></div>{!bills.length&&<p>{l('এই সময়ে কোনো বিল নেই।','इस अवधि में कोई बिल नहीं।','No bills in this period.')}</p>}</>}
 {tab==='payments'&&<><label className="report-filter">{l('দেখুন','दिखाएँ','Show')}<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">{l('সব লেনদেন','सभी लेन-देन','All movements')}</option><option value="in">{l('টাকা এসেছে','प्राप्त राशि','Money received')}</option><option value="out">{l('টাকা দিয়েছেন','भुगतान','Money paid')}</option><option value="expenses">{l('খরচের পেমেন্ট','खर्च भुगतान','Expense payments')}</option></select></label><div className="report-table"><table><thead><tr><th>{l('তারিখ / বিল','तारीख / बिल','Date / bill')}</th><th>{l('নাম','नाम','Name')}</th><th>{l('জমা','प्राप्त','In')}</th><th>{l('দেওয়া','भुगतान','Out')}</th></tr></thead><tbody>{movements.map(m=><tr key={m.id}><td>{m.date}<small>{m.reference}</small></td><td><button onClick={()=>setDetail({id:m.id.slice(m.id.indexOf(':')+1),source:m.id.startsWith('trade:')?'voucher':'expense'})}>{m.name}</button><small>{m.account==='cash'?l('নগদ','नकद','Cash'):l('ব্যাংক','बैंक','Bank')}</small></td><td>{BigInt(m.amount)>0n?money(m.amount):'—'}</td><td>{BigInt(m.amount)<0n?money(-BigInt(m.amount)):'—'}</td></tr>)}</tbody><tfoot><tr><th colSpan={2}>{l('মোট','कुल','Total')}</th><td>{money(movements.reduce((n,m)=>n+(BigInt(m.amount)>0n?BigInt(m.amount):0n),0n))}</td><td>{money(movements.reduce((n,m)=>n+(BigInt(m.amount)<0n?-BigInt(m.amount):0n),0n))}</td></tr></tfoot></table></div>{!movements.length&&<p>{l('এই সময়ে টাকা দেওয়া–নেওয়া নেই।','इस अवधि में कोई भुगतान नहीं।','No money movements in this period.')}</p>}</>}
 <LedgerDocumentActions language={language} document={exportDocument}/>
 {detail?.source==='voucher'&&<RecordDetail company={company} id={detail.id} mode="view" language={language} onClose={close} onChanged={changed}/>}
 {detail?.source==='expense'&&<ExpenseRecordDetail company={company} id={detail.id} mode="view" language={language} onClose={close} onChanged={changed}/>}
 </section>;
}

function reportLabels(language:Language){const l=(bn:string,hi:string,en:string)=>inLanguage(language,bn,hi,en);return {l,labels:{sale:l('বিক্রয়','बिक्री','Sales'),purchase:l('ক্রয়','खरीद','Purchases'),expense:l('খরচ','खर्च','Expenses')}};}
function ReportSummary({result,language,onDrill,productionEnabled}:Readonly<{result:ReturnType<typeof businessReport>;language:Language;productionEnabled:boolean|null;onDrill:(tab:'bills'|'payments',filter:string)=>void}>){const {l,labels}=reportLabels(language);
return <>
 <div className="report-summary">{[
 {label:labels.sale,value:result.sales,tab:'bills',filter:'sale'},
 {label:labels.purchase,value:result.purchases,tab:'bills',filter:'purchase'},
 {label:labels.expense,value:result.expense,tab:'payments',filter:'expenses'},
 {label:l('মোট বিল','कुल बिल','Total bills'),value:String(result.bills.length),tab:'bills',filter:'all'},
 {label:l('টাকা এসেছে','प्राप्त राशि','Money received'),value:result.received,tab:'payments',filter:'in'},
 {label:l('টাকা দিয়েছেন','भुगतान','Money paid'),value:result.paid,tab:'payments',filter:'out'},
 ].map(card=><button type="button" key={card.label} aria-label={card.label} onClick={()=>onDrill(card.tab as 'bills'|'payments',card.filter)}><span>{card.label} <span aria-hidden="true">›</span></span><strong>{typeof card.value==='bigint'?money(card.value):card.value}</strong></button>)}</div>
 <ProfitSummary result={result} language={language} productionEnabled={productionEnabled}/>
 </>;
}
