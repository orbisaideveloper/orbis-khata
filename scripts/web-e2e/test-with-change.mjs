import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const testFile = /^(?:src|tests|vendor)\/[\w./-]+\.test\.[cm]?[jt]sx?$/u
const browserFile = /^(?:e2e|e2e-central|e2e-ledger|e2e-google)\/[\w./-]+\.spec\.ts$/u
const testOnly = /(?:\.test\.[cm]?[jt]sx?$|\/__tests__\/|\/(?:test|androidTest)\/|^supabase\/tests\/)/u

function scopeOf(path) {
  if (testOnly.test(path)) return null
  if (/^(android\/|src\/(?:native|native-local|local-db)\/)/u.test(path)) return 'native'
  if (/^(pwa\/|public\/.*service-worker|src\/(?:sync|offline)[^/]*\/)/u.test(path)) return 'integrity'
  if (/^(vendor\/foundation-lottery\/runtime\/|supabase\/|src\/(?:accounting|daily-ledger|lottery|inventory|expense-profiles)\/.*\.[cm]?[jt]s$)/u.test(path)) return 'persisted'
  if (/^(scripts\/lottery-results\/(?!test_)|src\/|public\/|vendor\/|preview\/|index\.html$|capacitor\.config\.|vite.*\.config\.)/u.test(path)) return 'web'
  return null
}

export function validateChange({ files, baseline, current, declarations, browser, database, exists, inherited = () => false, priorBrowser = new Set() }) {
  const errors = []
  const requested = new Set()
  const source = files.filter(file => scopeOf(file.path))
  for (const { path, blob } of source) {
    const link = declarations.files[path]
    if (!link || link.blob !== blob || !link.behavior?.trim() ||
        !['NONE', 'COMPATIBLE', 'INTEGRATION REQUIRED', 'BLOCKED'].includes(link.syncImpact) ||
        !link.syncReason?.trim()) {
      errors.push('Missing exact-source test declaration for ' + path)
      continue
    }
    const ids = link.scenarios ?? []
    const tests = link.tests ?? []
    const validIds = Array.isArray(ids) && new Set(ids).size === ids.length &&
      ids.every(id => browser.has(id) || database.has(id))
    const validTests = Array.isArray(tests) && new Set(tests).size === tests.length &&
      tests.every(file => testFile.test(file) && !file.split('/').includes('..') && exists(file))
    if (!validIds || !validTests || !Array.isArray(ids) || !Array.isArray(tests) || !(ids.length + tests.length)) {
      errors.push('Missing or invalid executable evidence for ' + path)
      continue
    }
    if (link.reuse !== undefined && (typeof link.reuse !== 'string' || link.reuse.trim().length < 24)) {
      errors.push('Test reuse needs a specific assertion rationale for ' + path)
    }
    const testPaths = [...tests, ...ids.map(id => browser.get(id) ?? database.get(id))]
    if (!testPaths.some(file => files.some(change => change.path === file && change.blob !== 'deleted')) && !link.reuse) {
      errors.push('Update a mapped test or justify existing assertions for ' + path)
    }
    const scope = scopeOf(path)
    if (/^(vendor\/foundation-lottery\/runtime\/|supabase\/functions\/|src\/auth\/)|gateway|contract/u.test(path) && !tests.length) errors.push('API contract test required for ' + path)
    if (scope === 'persisted' && !ids.some(id => database.has(id))) errors.push('Persisted evidence required for ' + path)
    if (scope === 'web' && /\.(?:tsx|jsx|css|html)$/u.test(path) && !ids.some(id => browser.has(id))) errors.push('Browser interaction evidence required for ' + path)
    if ((scope === 'native' || scope === 'integrity') && !tests.length) errors.push('Integrity or native test required for ' + path)
    for (const file of tests) requested.add(file)
  }
  const inheritedRepairs = []
  const oldControls = new Map(baseline.files.flatMap(file => file.controls.map(c => [file.source + '#' + c.id, c.occurrences])))
  for (const file of current.files) for (const c of file.controls) {
    const key = file.source + '#' + c.id
    if (c.occurrences <= (oldControls.get(key) ?? 0)) continue
    const ids = declarations.controls[key]
    const link = declarations.files[file.source]
    const validIds = Array.isArray(ids) && ids.length && new Set(ids).size === ids.length &&
      ids.every(id => browser.has(id) && link?.scenarios?.includes(id))
    const sourceChanged = source.some(change => change.path === file.source)
    // A control already in the exact base source may be missing from that base's
    // recorded inventory. Repair it without a dummy runtime edit, but only by
    // adding a new registered executable browser spec in the same change.
    const recovered = validIds && !sourceChanged && link?.behavior?.trim() &&
      ['NONE','COMPATIBLE','INTEGRATION REQUIRED','BLOCKED'].includes(link?.syncImpact) &&
      link?.syncReason?.trim() && inherited(file.source, link.blob) &&
      ids.every(id => !priorBrowser.has(id) && files.some(change =>
        change.path === browser.get(id) && change.blob !== 'deleted'))
    if (!validIds || (!sourceChanged && !recovered)) {
      errors.push('New control needs mapped browser evidence in the same change: ' + key)
    } else if (recovered) {
      inheritedRepairs.push(key)
      for (const test of link.tests ?? []) {
        if (!testFile.test(test) || test.split('/').includes('..') || !exists(test)) errors.push('Invalid inherited-control regression: ' + test)
        else requested.add(test)
      }
    }
  }
  return { errors, tests: [...requested].sort(), changedProductFiles: source.length, inheritedRepairs }
}

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()

function run() {
  const base = process.argv[2]
  if (!base || !/^[a-f0-9]{40}$/u.test(base)) throw new Error('A full comparison base SHA is required')
  git('rev-parse', '--verify', base + '^{commit}')
  git('merge-base', '--is-ancestor', base, 'HEAD')
  const registry = 'scripts/web-e2e/'
  const baseline = JSON.parse(git('show', base + ':' + registry + 'controls.json'))
  const current = read(registry + 'controls.json')
  const declarations = { files: read(registry + 'change-evidence.json').files,
    controls: read(registry + 'control-register.json').mapped }
  const files = git('diff', '--no-renames', '--name-only', '-z', base, '--').split('\0').filter(Boolean)
    .map(path => ({ path, blob: existsSync(path) ? git('hash-object', '--', path) : 'deleted' }))
  const browser = new Map(read(registry + 'acceptance.json').scenarios
    .filter(scenario => browserFile.test(scenario.spec) && existsSync(scenario.spec) &&
      scenario.profiles.some(profile => !scenario.notApplicable?.[profile]))
    .map(scenario => [scenario.id, scenario.spec]))
  const database = new Map(read(registry + 'database-cases.json').map(scenario => [scenario.id, 'tests/daily-ledger/web-postgres.test.ts']))
  for (const scenario of read(registry + 'khata-database-cases.json')) {
    if (existsSync(scenario.spec)) database.set(scenario.id, scenario.spec)
  }
  const priorBrowser = new Set(JSON.parse(git('show', base + ':' + registry + 'acceptance.json')).scenarios.map(row => row.id))
  const inherited = (path, blob) => {
    try { return typeof blob === 'string' && git('rev-parse', base + ':' + path) === blob && git('hash-object', '--', path) === blob }
    catch { return false }
  }
  const result = validateChange({ files, baseline, current, declarations, browser, database, exists: existsSync, inherited, priorBrowser })
  if (result.errors.length) throw new Error(result.errors.join('\n'))
  console.log('Test-with-Change: %d product paths, %d exact inherited controls checked against %s', result.changedProductFiles, result.inheritedRepairs.length, base)
  if (process.argv.includes('--run-tests') && result.tests.length) {
    const temp = mkdtempSync(resolve(tmpdir(), 'khata-changed-tests-'))
    const report = resolve(temp, 'vitest.json')
    try {
      execFileSync('node_modules/.bin/vitest', ['run', '--maxWorkers=2',
        '--reporter=default', '--reporter=json', '--outputFile.json=' + report, ...result.tests], { stdio: 'inherit' })
      const outcomes = new Map(read(report).testResults.map(file => [file.name, file.assertionResults]))
      for (const file of result.tests) {
        const assertions = outcomes.get(resolve(file))
        if (!assertions?.length || assertions.some(assertion => assertion.status !== 'passed')) {
          throw new Error('Mapped component tests missing, skipped or unsuccessful: ' + file)
        }
      }
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  }
  if (process.env.KHATA_CHANGE_EVIDENCE_FILE) {
    mkdirSync(resolve(process.env.KHATA_CHANGE_EVIDENCE_FILE, '..'), { recursive: true })
    writeFileSync(process.env.KHATA_CHANGE_EVIDENCE_FILE,
      JSON.stringify({ ...result, base, sha: git('rev-parse', 'HEAD') }, null, 2) + '\n')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) run()
