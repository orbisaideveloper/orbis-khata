import ts from 'typescript'
import { spawnSync } from 'node:child_process'
import { createGit, json, readText } from './objects.mjs'

const suites = {
  'offline-primitives-not-live': [['src/local-db/sqlite-schema.ts', ['KHATA_LOCAL_SQLITE_V1']]],
  'daily-ledger': [
    ['src/daily-ledger/repository.ts', ['journal', 'businessIntentSchema', 'outbox']],
    ['src/daily-ledger/native-category-master.ts', ['categoryMasterSchema', 'categoryAssignmentSchema']],
  ],
}

function literals(path, body, names) {
  const src = ts.createSourceFile(path, body, ts.ScriptTarget.Latest, true)
  const rows = src.statements.filter(ts.isVariableStatement).flatMap(x => [...x.declarationList.declarations])
  return names.flatMap(name => readConstant(rows.find(x => x.name.getText(src) === name)?.initializer, name))
}

function readConstant(node, name) {
  if (!node) throw Error('Schema declaration missing: ' + name)
  if (ts.isAsExpression(node)) return readConstant(node.expression, name)
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(x => readConstant(x, name))
  if (!ts.isStringLiteralLike(node) || !/^CREATE (?:TABLE|TRIGGER|INDEX) IF NOT EXISTS /u.test(node.text)) {
    throw Error('Non-static or unexpected schema statement: ' + name)
  }
  return [node.text]
}

const git = createGit()
const commit = process.argv[2]
if (process.argv.length !== 3 || !/^[a-f0-9]{40}$/u.test(commit) || git.resolveRef(commit, 'commit') !== commit) {
  throw Error('Pass one exact committed source SHA')
}
const paths = new Map(git.tree(commit).map(x => [x.path, x]))
const jobs = Object.fromEntries(Object.entries(suites).map(([name, rows]) => [name, rows.flatMap(([path, ids]) => {
  const body = readText(git, paths.get(path))
  if (!body) throw Error('Missing committed SQLite source: ' + path)
  return literals(path, body, ids)
})]))
const runner = new URL('sqlite-fixture.py', import.meta.url)
const child = spawnSync('python3', ['-B', runner.pathname], { input: json(jobs), encoding: 'utf8', timeout: 15000 })
if (child.error || child.status !== 0) throw Error('SQLite fixture failed: ' + (child.error?.message ?? child.stderr))
console.log(json({ schema: 1, commit, tree: git.resolveRef(commit, 'tree'), ...JSON.parse(child.stdout) }))
