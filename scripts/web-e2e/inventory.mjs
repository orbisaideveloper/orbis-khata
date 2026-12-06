import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { checkControlCoverage } from './control-coverage.mjs'

const fixture = new URL('./controls.json', import.meta.url)
const normalize = value => value.replace(/\s+/gu, ' ').trim()
const native = /^(src\/native(?:-local)?\/|src\/daily-ledger\/Android|src\/.*DevicePreview\.tsx$)/u

function discover(directory, files) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory() && entry.name !== 'test') discover(path, files)
    if (entry.isFile() && /(?<!\.test)\.tsx$/u.test(entry.name)) files.push(path)
  }
}

function identifyControl(node, source) {
  if (!(ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))) return undefined
  const tag = node.tagName.getText(source)
  const attributes = node.attributes.properties.filter(ts.isJsxAttribute)
  const events = attributes.filter(attribute => /^on[A-Z]/u.test(attribute.name.getText(source)))
  const link = attributes.find(attribute => attribute.name.getText(source) === 'href')
  const nativeControl = /^(button|input|select|textarea|summary|a)$/u.test(tag)
  if (events.length === 0 && !nativeControl) return undefined
  const identity = attributes.filter(attribute => /^(type|name|aria-label|role|disabled)$/u.test(attribute.name.getText(source)))
  const values = [...identity, ...events, ...(link ? [link] : [])].map(attribute => normalize(attribute.getText(source)))
  const label = ts.isJsxOpeningElement(node) ? node.parent.children
    .filter(child => ts.isJsxText(child) || ts.isJsxExpression(child))
    .map(child => normalize(child.getText(source))).join(' ').slice(0, 240) : ''
  return { tag, signature: JSON.stringify([tag, values, label]),
    conditional: identity.some(attribute => attribute.name.getText(source) === 'disabled') }
}

const files = []
discover('src', files)
const records = []
let inputs = 0
for (const path of files.sort()) {
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const controls = new Map()
  function visit(node) {
    const control = identifyControl(node, source)
    if (control) {
      inputs++
      const id = createHash('sha256').update(control.signature).digest('hex').slice(0, 16)
      const prior = controls.get(id)
      if (prior) prior.occurrences++
      else controls.set(id, { id, tag: control.tag, occurrences: 1,
        classification: native.test(path) ? 'native acceptance required' : control.conditional ? 'conditional candidate' : 'functional candidate' })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  if (controls.size) records.push({ source: path, controls: [...controls.values()].sort((a, b) => a.id.localeCompare(b.id)) })
}
const output = JSON.stringify({ parser: 'TypeScript JSX', filesWithControls: records.length, candidates: inputs, files: records })
const load = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const register = load('./control-register.json')
const problems = checkControlCoverage(JSON.parse(output), register,
  new Set(load('./acceptance.json').scenarios.map(scenario => scenario.id)))
if (problems.length) {
  console.error(problems.join('\n'))
  process.exitCode = 1
}
if (process.argv.includes('--record') && !problems.length) writeFileSync(fixture, output + '\n')
else if (readFileSync(fixture, 'utf8').trim() !== output) {
  const oldFiles = new Map(JSON.parse(readFileSync(fixture, 'utf8')).files.map(file => [file.source, file.controls]))
  const changed = records.filter(file => JSON.stringify(file.controls) !== JSON.stringify(oldFiles.get(file.source)))
  const removed = [...oldFiles.keys()].filter(path => !records.some(file => file.source === path))
  console.error('Review changed control candidates and update scenario evidence before recording inventory:')
  console.error([...changed.map(file => file.source), ...removed].join('\n'))
  process.exitCode = 1
}
console.log('Inventory: %d JSX candidates across %d source files. Static candidates require human journey mapping.', inputs, records.length)
console.log('Per-control disposition: %d mapped, %d known gaps.', Object.keys(register.mapped).length, Object.keys(register.knownGaps).length)
