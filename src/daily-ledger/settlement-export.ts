import type { Command } from './journal'

function csvText(value: string) {
  const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"', '""') + '"'
}

function exportRows(rows: readonly Command[], obligationId: (row: Command) => string, filename: string) {
  const lines = ['date,type,amount_paise,account,operation_id,obligation_id,reverses_operation_id,note']
  for (const row of rows) {
    const reversal = row.kind === 'reversal' ? row.originalId : ''
    lines.push([row.date, row.kind, 'amountMinor' in row ? row.amountMinor : '', 'wallet' in row ? row.wallet : '',
      row.id, obligationId(row), reversal, row.note].map(csvText).join(','))
  }
  return new File(['\uFEFF' + lines.join('\r\n') + '\r\n'], filename, { type: 'text/csv;charset=utf-8' })
}

export function settlementExport(rows: readonly Command[], obligationId: string) {
  return exportRows(rows, () => obligationId, 'daily-ledger-settlements.csv')
}

export function personHistoryExport(history: readonly Command[], personId: string) {
  const roots = new Map<string, string>()
  for (const row of history) {
    if ('personId' in row && row.personId === personId) roots.set(row.id, row.id)
  }
  for (const row of history) {
    if (row.kind === 'loanRepay' && roots.has(row.obligationId)) roots.set(row.id, row.obligationId)
  }
  for (const row of history) {
    if (row.kind !== 'reversal') continue
    const root = roots.get(row.originalId)
    if (root) roots.set(row.id, root)
  }
  const rows = history.filter(row => roots.has(row.id)).sort((left, right) => left.date.localeCompare(right.date))
  return exportRows(rows, row => roots.get(row.id) ?? '', 'daily-ledger-person-history.csv')
}

export function downloadDailyLedgerCsv(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
