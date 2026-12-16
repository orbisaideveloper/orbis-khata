import type { Language } from '../i18n'
import { rangeExpenses, type BudgetCategoryScope } from './budget'
import { businessHistory } from './business-accounts'
import { displayAmount, label } from './copy'
import { householdView } from './household'
import { loanDirection, validDate, type Entry } from './journal'
import { shellText } from './shell-copy'

type ReportRange = Readonly<{ from: string; to: string }>

function reportAmounts(entries: readonly Entry[], { from, to }: ReportRange, budgetScope: BudgetCategoryScope) {
  const budget = rangeExpenses(entries, from, to, budgetScope).reduce((sum, row) => sum + row.amount, 0n)
  const { loans } = householdView(entries, to)
  let receivable = 0n, payable = 0n, received = 0n, paid = 0n
  for (const row of loans) {
    if (row.reversed) continue
    const outstanding = BigInt(row.command.amountMinor) - row.paid
    if (loanDirection(row.command.kind) === 'lend') receivable += outstanding
    else payable += outstanding
  }
  for (const row of businessHistory(entries.filter(({ command }) => command.date <= to))) {
    if (row.date < from) continue
    if (row.direction === 'receive') received += BigInt(row.amountMinor)
    else paid += BigInt(row.amountMinor)
  }
  return { budget, receivable, payable, received, paid }
}

export function ReportOverview({ entries, language, range, budgetScope, businessAvailable }: Readonly<{
  entries: readonly Entry[]; language: Language; range: ReportRange; budgetScope: BudgetCategoryScope; businessAvailable: boolean
}>) {
  if (!validDate(range.from) || !validDate(range.to) || range.from > range.to) return null
  const { budget, receivable, payable, received, paid } = reportAmounts(entries, range, budgetScope)
  const name = shellText(language, 'reportOverview')
  const blocks = [
    { title: label(language,'budgetTab'), rows: [[shellText(language,'reportBudgetSpent'), budget]] as const },
    { title: shellText(language,'dues'), hint: shellText(language,'asOfPeriodEnd'),
      rows: [[label(language,'receivable'), receivable], [label(language,'payable'), payable]] as const },
    { title: shellText(language,'business'), rows: [[shellText(language,'businessTotalCollections'), businessAvailable ? received : undefined], [shellText(language,'businessTotalExpenses'), businessAvailable ? paid : undefined]] as const },
  ]
  return <section className="daily-report-overview" aria-label={name}>
    <h2>{name}</h2>
    <div className="daily-report-overview-grid">{blocks.map(({title, hint, rows}) => <div key={title}>
      <h3>{title}</h3>
      {hint && <small>{hint}</small>}
      <dl>{rows.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value === undefined ? '—' : displayAmount(value, language)}</dd></div>)}</dl>
    </div>)}</div>
  </section>
}
