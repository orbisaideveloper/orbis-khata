import { useRef, useState } from 'react'
import type { Language } from '../i18n'
import { money } from '../accounting/model'
import { inLanguage } from '../localize'
import type { PartyStatement } from './statement'
import { reservePdfWindow } from '../native/open-document'
import './recent-lottery-statement.css'

type Row = PartyStatement['rows'][number]
type Cell = readonly [string, string]

function localValue(value: string, language: Language): string {
  if (language !== 'bn') return value
  const digits = '০১২৩৪৫৬৭৮৯'
  return value.replace(/₹[\d,.]+/gu, currency => currency.replace(/\.00$/u, '').replace(/(\.\d)0$/u, '$1'))
    .replace(/\d/gu, digit => digits[Number(digit)])
}

function amount(value?: string): string {
  return value === undefined ? '—' : money(value)
}

function netCommission(row: Row): string {
  return row.commission === undefined || row.tds === undefined ? '—' : money(BigInt(row.commission) - BigInt(row.tds))
}

function paymentMethods(row: Row): Cell[] {
  return ([
    ['Cash', row.split?.cashPaise], ['Bank', row.split?.bankPaise], ['PWD', row.split?.pwtPaise],
    ['UPI', row.split?.upiPaise], ['Cheque', row.split?.chequePaise],
  ] as const).filter(([, value]) => value !== undefined && BigInt(value) !== 0n)
    .map(([name, value]) => [name, amount(value)])
}

function labels(language: Language) {
  const t = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  return {
    title: t('লটারি স্টেটমেন্ট', 'लॉटरी विवरण', 'Lottery statement'),
    latest: t('সর্বশেষ ২০টি লেনদেন', 'आखिरी 20 लेनदेन', 'Latest 20 transactions'),
    pdf: t('PDF সংরক্ষণ করুন', 'PDF सहेजें', 'Save PDF'),
    date: t('তারিখ', 'तारीख', 'Date'),
    bill: t('নেট বিল', 'नेट बिल', 'Net bill'),
    commission: t('নেট কমিশন', 'नेट कमीशन', 'Net commission'),
    payment: t('পেমেন্ট', 'भुगतान', 'Payment'),
    balance: t('ব্যালেন্স', 'शेष', 'Balance'),
    dispatch: t('মোট টিকিট', 'कुल टिकट', 'Total tickets'),
    returned: t('রিটার্ন', 'वापसी', 'Returns'),
    net: t('নেট টিকিট', 'नेट टिकट', 'Net tickets'),
    gross: t('মোট মূল্য', 'कुल मूल्य', 'Gross amount'),
    grossCommission: t('কমিশন', 'कमीशन', 'Commission'),
    tds: t('টিডিএস', 'टीडीएस', 'TDS'),
    rate: t('দর', 'दर', 'Rate'),
    bank: t('ব্যাংক', 'बैंक', 'Bank'),
    pwd: 'PWD',
    cash: t('ক্যাশ', 'नकद', 'Cash'),
    unlistedMethods: t('অন্যান্য পেমেন্ট', 'अन्य भुगतान', 'Other payment methods'),
    exported: t('তৈরির তারিখ ও সময়', 'बनाने की तारीख और समय', 'Generated at'),
    empty: t('কোনো লেনদেন নেই', 'कोई लेनदेन नहीं', 'No transactions'),
    closing: t('শেষ ব্যালেন্স', 'अंतिम शेष', 'Closing balance'),
    close: t('বন্ধ করুন', 'बंद करें', 'Close'),
  }
}

function compactDate(value: string): string {
  return value.slice(8, 10) + '/' + value.slice(5, 7) + '/' + value.slice(2, 4)
}

function billCells(row: Row, text: ReturnType<typeof labels>): Cell[] {
  return [
    [text.dispatch, row.quantity ?? '—'], [text.returned, row.returned ?? '—'], [text.net, row.netQuantity ?? '—'],
    [text.gross, amount(row.gross)], [text.grossCommission, amount(row.commission)], [text.tds, amount(row.tds)],
  ]
}

function summaryCells(row: Row, text: ReturnType<typeof labels>): Cell[] {
  return [
    [text.bill, row.kind === 'payment' ? '—' : amount(row.business)],
    [text.commission, netCommission(row)],
    [text.payment, row.kind === 'payment' ? amount(row.money) : '—'],
  ]
}
function columnValues(row: Row, text: ReturnType<typeof labels>): string[] {
  return [
    ...billCells(row, text).slice(0, 3).map(([, value]) => value),
    amount(row.rate), amount(row.gross), amount(row.commission), amount(row.tds),
    netCommission(row), row.kind === 'payment' ? '—' : amount(row.business),
    amount(row.split?.bankPaise), amount(row.split?.pwtPaise), amount(row.split?.cashPaise),
    row.kind === 'payment' ? amount(row.money) : '—', amount(row.balance),
  ]
}

const compactColumns = [0, 9, 8, 13, 14]
const wideColumns = Array.from({ length: 15 }, (_, index) => index)
function columns(text: ReturnType<typeof labels>) {
  return [text.date, text.dispatch, text.returned, text.net, text.rate, text.gross, text.grossCommission, text.tds,
    text.commission, text.bill, text.bank, text.pwd, text.cash, text.payment, text.balance]
}

function otherPaymentNotes(rows: Row[], label: string): string[] {
  return rows.flatMap(row => {
    const methods = paymentMethods(row).filter(([name]) => name === 'UPI' || name === 'Cheque')
    return methods.length ? [compactDate(row.date) + ' · ' + label + ': ' + methods.map(pair => pair.join(' ')).join(' · ')] : []
  })
}


export function RecentLotteryStatement({ statement, language, onPdfOpened }: Readonly<{ statement: PartyStatement; language: Language; onPdfOpened?: () => void }>) {
  const text = labels(language)
  const dialog = useRef<HTMLDialogElement>(null)
  const [detail, setDetail] = useState<Row>()
  const busy = useRef(false)
  const [pdfFailed, setPdfFailed] = useState(false)
  async function savePdf() {
    if (busy.current) return
    busy.current = true
    setPdfFailed(false)
    const target = reservePdfWindow()
    try {
      const { exportLedger } = await import('../accounting/ledger-export')
      const result = await exportLedger({
        name: statement.party,
        statementHeading: { issuer: statement.source, partyLabel: text.title },
        from: statement.from,
        to: statement.to,
        headings: columns(text),
        rows: statement.rows.map(row => [compactDate(row.date), ...columnValues(row, text)].map(value => localValue(value, language))),
        exportNote: text.exported + ': ' + new Date().toLocaleString(inLanguage(language, 'bn-IN', 'hi-IN', 'en-IN'), { timeZone: 'Asia/Kolkata' }) + ' IST',
        totals: [...otherPaymentNotes(statement.rows, text.unlistedMethods), text.closing, amount(statement.balance)].map(value => localValue(value, language)),
        numberedA4: true,
        landscape: true,
      }, 'pdf', target)
      if (result === 'opened') onPdfOpened?.()
      if (result === 'no-viewer') setPdfFailed(true)
    } catch {
      target?.close()
      setPdfFailed(true)
    } finally {
      busy.current = false
    }
  }
  function openRow(row: Row) {
    setDetail(row)
    dialog.current?.showModal()
  }
  return <section className="lottery-customer-recent" aria-label={text.title}>
    <header className="lottery-customer-profile">
      <div><h2>{statement.source}</h2><p>{statement.party} · {text.title}</p></div>
      <button type="button" onClick={() => { void savePdf() }}>{text.pdf}</button>
    </header>
    {pdfFailed && <p role="alert">{inLanguage(language, "PDF খোলা যায়নি।", "PDF नहीं खुल सका।", "PDF could not be opened.")}</p>}
    <p className="lottery-customer-window">{text.latest}</p>
    <div className="lottery-customer-scroll">
      <LotteryStatementTable statement={statement} text={text} language={language} open={openRow} wide={false}/>
      <LotteryStatementTable statement={statement} text={text} language={language} open={openRow} wide/>
    </div>
    {!statement.rows.length && <p>{text.empty}</p>}
    <footer className="lottery-customer-footer">ORBIS · {text.title}</footer>
    <dialog className="lottery-customer-dialog" ref={dialog} aria-label={text.title}>
      <header><strong>{text.title}</strong><form method="dialog"><button type="submit" aria-label={text.close}>×</button></form></header>
      {detail && <div>
        <h3>{localValue(compactDate(detail.date), language)}</h3>
        <dl>{[...(detail.kind === 'payment' ? [] : billCells(detail, text)), ...summaryCells(detail, text),
          ...paymentMethods(detail), [text.balance, amount(detail.balance)] as const
        ].filter(([, value]) => value !== '—').map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{localValue(value, language)}</dd></div>)}</dl>
      </div>}
    </dialog>
  </section>
}

function LotteryStatementTable({ statement, text, language, open, wide }: Readonly<{
  statement: PartyStatement; text: ReturnType<typeof labels>; language: Language; open: (row: Row) => void; wide: boolean;
}>) {
  const columnIndexes = wide ? wideColumns : compactColumns
  const titles = columns(text)
  return <table aria-label={text.title} className={wide ? 'lottery-wide-table' : 'lottery-compact-table'}>
    <thead><tr>{columnIndexes.map(index => <th scope="col" key={titles[index]}>{titles[index]}</th>)}</tr></thead>
    <tbody>{statement.rows.map(row => <LotteryStatementRow key={row.id} row={row} titles={titles} text={text} language={language}
      columnIndexes={columnIndexes} open={() => open(row)}/>)}</tbody>
    <tfoot><tr><th scope="row" colSpan={columnIndexes.length - 1}>{text.closing}</th>
      <td>{localValue(amount(statement.balance), language)}</td></tr></tfoot>
  </table>
}

function LotteryStatementRow({ row, titles, text, language, columnIndexes, open }: Readonly<{
  row: Row; titles: string[]; text: ReturnType<typeof labels>; language: Language; columnIndexes: number[]; open: () => void;
}>) {
  const values = columnValues(row, text)
  return <tr>
    <th scope="row"><button type="button" onClick={open}>{localValue(compactDate(row.date), language)}</button></th>
    {columnIndexes.slice(1).map(index => <td key={titles[index]}>{localValue(values[index - 1], language)}</td>)}
  </tr>
}
