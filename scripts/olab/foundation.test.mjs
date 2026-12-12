import assert from 'node:assert/strict'
import test from 'node:test'
import { ownerIndex, verifyFoundation } from './foundation.mjs'
import { renderBlueprint } from './blueprint.mjs'

const fixture = () => ({
  schema: 1,
  rows: Array.from({ length: 7 }, (_, i) => ({
    id: 'FIXTURE-' + (i + 1), priority: i + 1, status: 'source-observed',
    views: ['B04'], title: 'Fixture', statement: 'Synthetic source relationship',
    gap: 'No runtime claim', refs: [{ path: 'src/sample.ts', anchor: 'trustedAnchor' }],
  })),
})

test('OFRA source anchors resolve to exact lines and disappear from valid evidence when stale', () => {
  const result = verifyFoundation(fixture(), () => '// start\ntrustedAnchor()\n')
  assert.equal(result.rows.length, 7)
  assert.equal(result.rows[0].refs[0].line, 2)
  assert.deepEqual(result.findings, [])
  const stale = verifyFoundation(fixture(), () => 'different code')
  assert.equal(stale.findings.length, 7)
  assert.equal(stale.findings[0].code, 'STALE_FOUNDATION_REFERENCE')
  assert.equal(stale.rows[0].refs[0].line, null)
})

test('OFRA rejects duplicate IDs, missing priorities and malformed views', () => {
  const a = fixture()
  a.rows.push(a.rows[0])
  assert.throws(() => verifyFoundation(a, () => ''), /duplicate/)
  const b = fixture()
  b.rows.pop()
  assert.throws(() => verifyFoundation(b, () => ''), /seven priorities/)
  const c = fixture()
  c.rows[0].views = ['B11']
  assert.throws(() => verifyFoundation(c, () => ''), /Invalid/)
})

test('blueprint links OFRA by view and does not infer runtime status', () => {
  const foundation = verifyFoundation(fixture(), () => 'trustedAnchor').rows
  const views = renderBlueprint({ files: [], graph: {}, foundation })
  assert.match(views['B04.md'], /OFRA foundation evidence.*FIXTURE-1/s)
  assert.doesNotMatch(views['B06.md'], /FIXTURE-1/)
})

test('owner index is reproducible, omits arbitrary data, and rejects invalid mapping claims', () => {
  const inputs = { base: 'a'.repeat(40), head: 'b'.repeat(40), tree: 'c'.repeat(40),
    status: 'MAPPING_COMPLETE_REVIEW_REQUIRED', tracked: 100, changed: 20, mapped: 20,
    views: 10, modules: 43, foundationRefs: 7, findings: 0 }
  const report = ownerIndex({ ...inputs, credentials: 'secret marker', payload: 'private marker' })
  assert.deepEqual(report, ownerIndex(inputs))
  assert.match(report.sha256, /^[a-f\d]{64}$/u)
  assert.doesNotMatch(JSON.stringify(report), /secret marker|private marker/)
  assert.throws(() => ownerIndex({ ...inputs, mapped: 19 }), /Invalid/)
  assert.throws(() => ownerIndex({ ...inputs, head: 'refs/heads/main' }), /Invalid/)
  assert.throws(() => ownerIndex({ ...inputs, findings: 'private marker' }), /Invalid/)
})
