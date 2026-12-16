/** The alternate view cannot choose a company, owner or arbitrary recipient. */
export function partySharingDatabaseCommand(input: Record<string, unknown>) {
  if (input.action !== 'recent-statement') return input
  return { action: 'statement', id: input.id, from: '0001-01-01', to: '9999-12-31', offset: 0 }
}

export function advertiseRecentStatement(rows: unknown) {
  return Array.isArray(rows) ? rows.map((row: unknown) => ({
    ...row as Record<string, unknown>,
    recentStatement: true,
  })) : rows
}
