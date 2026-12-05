import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const suites = {
  central: 'playwright.central.config.ts',
  ledger: 'playwright.ledger.config.ts',
  smoke: 'playwright.config.ts',
  google: 'playwright.google.config.ts',
}

export function collectCases(report) {
  if (!Array.isArray(report?.suites) || !Array.isArray(report.errors)) throw new Error('Invalid Playwright report')
  const rows = []
  function visit(suite, parents) {
    for (const spec of suite.specs ?? []) {
      const title = [...parents, spec.title].join(' › ')
      for (const test of spec.tests ?? []) rows.push({ file: spec.file, title, project: test.projectName, test })
    }
    for (const child of suite.suites ?? []) visit(child, [...parents, child.title])
  }
  for (const suite of report.suites) visit(suite, [])
  return rows
}

function key({ file, title, project }) {
  return JSON.stringify([file, title, project])
}

export function verifyReport(name, registration, report) {
  const expected = new Map()
  const errors = []
  const findings = []
  for (const item of registration) {
    for (const project of item.profiles) {
      const id = key({ ...item, project })
      if (expected.has(id)) errors.push('Duplicate registered case ' + id)
      expected.set(id, item)
    }
    for (const project of Object.keys(item.notApplicable ?? {})) {
      if (!item.profiles.includes(project) || !item.notApplicable[project].trim()) errors.push('Invalid non-applicability for ' + item.id)
    }
  }
  const counts = { registered: expected.size, passed: 0, failed: 0, skipped: 0, flaky: 0, notExecuted: 0 }
  if (!expected.size) errors.push('Empty suite registration')
  if (!report) {
    counts.notExecuted = expected.size
    return { name, counts, errors: [...errors, 'Playwright report missing or unreadable'], findings }
  }
  if (report.errors.length) errors.push('Playwright reported ' + report.errors.length + ' runner error(s)')
  const seen = new Set()
  for (const { test, project, ...row } of collectCases(report)) {
    const id = key({ ...row, project }), item = expected.get(id)
    if (seen.has(id)) { errors.push('Duplicate executed case ' + id); continue }
    seen.add(id)
    if (!item) { errors.push('Unregistered case ' + id); continue }
    const deliberateSkip = item.notApplicable?.[project]
    const [attempt] = test.results ?? []
    let status
    if (test.status === 'flaky' || (test.results?.length ?? 0) > 1) status = 'flaky'
    else if (deliberateSkip && test.status === 'skipped' && (!attempt || attempt.status === 'skipped')) status = 'skipped'
    else if (!attempt || attempt.status === 'skipped' || attempt.status === 'interrupted') status = 'notExecuted'
    else if (!deliberateSkip && test.expectedStatus === 'passed' && test.status === 'expected' && attempt.status === 'passed') status = 'passed'
    else status = 'failed'
    counts[status]++
    if (status !== 'passed' && status !== 'skipped') {
      errors.push([item.id, project, status].join(' '))
    }
    findings.push({ id: item.id, project, status, expected: item.expected, reason: deliberateSkip })
  }
  for (const [id, item] of expected) if (!seen.has(id)) {
    counts.notExecuted++
    errors.push('Registered case missing ' + id)
    findings.push({ id: item.id, project: JSON.parse(id)[2], status: 'notExecuted', expected: item.expected })
  }
  return { name, counts, errors, findings }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function run() {
  const directory = process.argv[2] ?? 'web-e2e-reports'
  const register = readJson(new URL('./acceptance.json', import.meta.url))
  const ids = register.scenarios.map(item => item.id)
  if (new Set(ids).size !== ids.length || register.scenarios.some(item => !Object.hasOwn(suites, item.suite))) {
    throw new Error('Duplicate IDs or unknown suite in acceptance register')
  }
  const results = Object.keys(suites).map(name => {
    let report
    try { report = readJson(resolve(directory, name + '.json')); collectCases(report) }
    catch { report = undefined }
    return verifyReport(name, register.scenarios.filter(item => item.suite === name), report)
  })
  const passed = results.every(result => !result.errors.length)
  const metadata = { repository: process.env.GITHUB_REPOSITORY ?? 'orbisaideveloper/orbis-khata',
    sha: process.env.GITHUB_SHA ?? null, branch: process.env.GITHUB_REF_NAME ?? null,
    runUrl: process.env.GITHUB_RUN_ID ? `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
    trigger: process.env.GITHUB_EVENT_NAME ?? 'local',
    timeIST: new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeStyle: 'long', timeZone: 'Asia/Kolkata' }).format(),
    certification: passed ? 'registered isolated browser scope passed' : 'registered browser scope failed',
  }
  console.log(JSON.stringify({ ...metadata, passed, results }, null, 2))
  process.exitCode = passed ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) run()
