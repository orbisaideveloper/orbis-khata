import { compare, digest, json } from './objects.mjs'

const viewIds = /^B(?:0[1-9]|10)$/u
const commitId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u
const summaryStates = new Set(['MAPPING_COMPLETE_REVIEW_REQUIRED', 'PARTIAL_MAPPING', 'EXPLICIT_DRIFT'])
export const foundationPath = 'docs/architecture/foundation.json'

function text(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function validRow(row) {
  return row && typeof row.id === 'string' && /^[A-Z][A-Z0-9-]+$/u.test(row.id) &&
    Number.isInteger(row.priority) && row.priority >= 1 && row.priority <= 7 &&
    row.status === 'source-observed' && [row.title, row.statement, row.gap].every(text) &&
    Array.isArray(row.views) && row.views.length > 0 && new Set(row.views).size === row.views.length &&
    row.views.every(view => typeof view === 'string' && viewIds.test(view)) &&
    Array.isArray(row.refs) && row.refs.length > 0 &&
    row.refs.every(ref => ref && text(ref.path) && text(ref.anchor))
}

export function verifyFoundation(catalog, source) {
  if (!catalog) return { rows: [], findings: [] } // exact historical head before the register existed
  if (catalog.schema !== 1 || !Array.isArray(catalog.rows)) throw Error('Invalid OFRA foundation schema')
  const rows = [], findings = [], seen = new Set(), priorities = new Set()
  for (const row of catalog.rows) {
    if (!validRow(row) || seen.has(row.id)) throw Error('Invalid or duplicate OFRA foundation row')
    seen.add(row.id)
    priorities.add(row.priority)
    const refs = row.refs.map(ref => {
      const content = source(ref.path)
      const index = typeof content === 'string' ? content.indexOf(ref.anchor) : -1
      if (index === -1) findings.push({ id: row.id, path: ref.path, code: 'STALE_FOUNDATION_REFERENCE' })
      return { ...ref, line: index < 0 ? null : content.slice(0, index).split('\n').length }
    })
    rows.push({ ...row, refs })
  }
  if (priorities.size !== 7) throw Error('OFRA foundation must cover all seven priorities')
  return { rows: rows.sort((a, b) => compare(a.id, b.id)), findings }
}

/** An allowlisted projection. Do not pass actual customer data or arbitrary report paths/URLs. */
export function ownerIndex({ base, head, tree, status, tracked, changed, mapped, views, modules, foundationRefs, findings }) {
  if (![base, head, tree].every(x => typeof x === 'string' && commitId.test(x)) || base === head ||
    !summaryStates.has(status) || ![tracked, changed, mapped, views, modules, foundationRefs, findings]
      .every(x => Number.isSafeInteger(x) && x >= 0) || mapped > changed ||
    status === 'MAPPING_COMPLETE_REVIEW_REQUIRED' && mapped !== changed) {
    throw Error('Invalid owner architecture index input')
  }
  const record = {
    schema: 1,
    repository: 'orbisaideveloper/orbis-khata',
    base, head, tree, status,
    counts: { tracked, changed, mapped, views, modules, foundationRefs, findings },
    evidence: 'LOCAL_STRUCTURAL_ONLY',
    hosted: 'NOT_ATTESTED',
    next: 'INDEPENDENT_REVIEW_BEFORE_PUBLICATION',
  }
  return { ...record, sha256: digest(json(record)) }
}
