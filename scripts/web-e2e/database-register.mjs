// Explicit evidence contracts. The private QA HTTP probe emits a log, not a PostgreSQL result.
export function validKhataDatabaseRegistration(item, exists) {
  if (!item.title || !exists(item.spec)) return false
  if (item.id === 'DB-RELAY-QA-HTTP-01') {
    return item.spec === 'scripts/verify-qa-private-http.mjs' && item.evidence === 'qa-private-http.log'
  }
  if (item.id === 'DB-OQE-DURABLE-01') {
    return item.spec === 'scripts/oqe/durable-book.mjs' && item.evidence === 'oqe-durable-book.json'
  }
  return ['khata-production.json', 'relay-policy.json', 'party-sharing-policy.json',
    'lottery-row-storage.json'].includes(item.evidence)
}
