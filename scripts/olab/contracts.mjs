import ts from 'typescript'
import { compare } from './objects.mjs'

const selected = {
  'src/accounting/server-gateway.ts': ['KhataPrincipal', 'KhataOperation', 'khataOperation'],
  'src/accounting/workspace-contract.ts': ['WorkspaceSettings', 'validSettings', 'workspaceInput'],
  'src/auth/customer-session.ts': ['CentralSession'],
  'src/daily-ledger/web-contract.ts': ['AuditEvent', 'AuditPage', 'CategoryPage', 'Receipt', 'Page', 'dailyWebInput'],
  'src/daily-ledger/journal.ts': ['Command', 'Entry', 'BusinessCash'],
  'src/customer-view/relay/model.ts': ['Scope', 'Row', 'Dataset', 'Patch', 'Link', 'Envelope', 'RelayCommand', 'relayCommand'],
  'src/lottery/protocol.ts': ['LotteryInput', 'lotteryInput'],
  'src/sync/protocol.ts': ['SyncEnvelope', 'SyncReceipt'],
  'src/sync/portable-backup.ts': ['PortableQueueBackup'],
}
const native = 'android/app/src/main/java/com/orbisaideveloper/khata/'
const javaStem = /^Orbis[A-Za-z]+\.java$/u
const byName = (a, b) => compare(a.name, b.name)
const typeText = (node, input) => node?.getText(input).replace(/\s+/gu, ' ').trim() ?? null

function describeType(node, input) {
  if (ts.isParenthesizedTypeNode(node)) return describeType(node.type, input)
  if (ts.isTypeReferenceNode(node) && node.typeName.getText(input) === 'Readonly' && node.typeArguments?.length === 1) {
    return describeType(node.typeArguments[0], input)
  }
  if (ts.isUnionTypeNode(node) || ts.isIntersectionTypeNode(node)) {
    return { form: ts.isUnionTypeNode(node) ? 'union' : 'intersection', members: node.types.map(x => describeType(x, input)) }
  }
  if (ts.isTypeLiteralNode(node)) {
    const fields = node.members.filter(x => ts.isPropertySignature(x)).map(x => ({
      name: x.name.getText(input), optional: Boolean(x.questionToken), type: typeText(x.type, input),
    })).sort(byName)
    return { form: 'object', fields, unresolvedMembers: node.members.length - fields.length }
  }
  return { form: 'source-type-reference-or-scalar', expression: typeText(node, input) }
}

function caseSurface(statement, param, input) {
  const target = statement.expression
  if (!ts.isPropertyAccessExpression(target) || !ts.isIdentifier(target.expression) ||
      target.expression.text !== param || target.name.text !== 'action') return []
  return statement.caseBlock.clauses.flatMap(clause => {
    if (!ts.isCaseClause(clause) || !ts.isStringLiteral(clause.expression)) return []
    const fields=new Set()
    const visit = node => {
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text===param) {
        fields.add(node.name.text)
      }
      ts.forEachChild(node,visit)
    }
    clause.statements.forEach(visit)
    return [{ action:clause.expression.text, directFields:[...fields].sort(compare), aliasOrEmpty:clause.statements.length===0,
      line:input.getLineAndCharacterOfPosition(clause.getStart(input)).line+1 }]
  })
}

export function typeSurface(path, body, names) {
  if (typeof body !== 'string') return { path, contracts: [], missing: names }
  const input = ts.createSourceFile(path, body, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  if (input.parseDiagnostics.length) throw Error('Unable to parse contract source: ' + path)
  const entries = input.statements.flatMap(node => {
    if (!node.name || !ts.isIdentifier(node.name) || !names.includes(node.name.text)) return []
    const name = node.name.text
    const line = input.getLineAndCharacterOfPosition(node.getStart(input)).line + 1
    if (ts.isTypeAliasDeclaration(node)) return [{ name, line, shape: describeType(node.type, input) }]
    if (ts.isFunctionDeclaration(node)) {
      const principal=node.parameters[0]?.name
      const actions=principal&&ts.isIdentifier(principal)
        ? (node.body?.statements??[]).filter(ts.isSwitchStatement).flatMap(x=>caseSurface(x,principal.text,input))
        : []
      return [{ name, line, actions, parameters: node.parameters.map(p => ({
        name: p.name.getText(input), optional: Boolean(p.questionToken || p.initializer), type: typeText(p.type, input),
      })), returns: typeText(node.type, input), note: 'Runtime validation and handler semantics require independent tests.' }]
    }
    return []
  }).sort(byName)
  return { path, contracts: entries, missing: names.filter(name => !entries.some(x => x.name === name)) }
}

export function javaSurface(path, body) {
  // Bounded signature indexing, not a Java parser or bridge execution. The AST
  // evidence index stays separate; unsupported signatures remain explicit.
  const clean = body.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/[^\n]*/gmu, block => block.replace(/[^\n]/gu, ' '))
  const plugin = /@CapacitorPlugin\s*\(\s*name\s*=\s*"([A-Za-z][A-Za-z0-9]*)"/u.exec(clean)?.[1] ?? null
  const matches = [...clean.matchAll(/@PluginMethod\s+public\s+(?:(?:synchronized|final)\s+)*void\s+(\w+)\s*\(\s*PluginCall\s+\w+\s*\)/gu)]
  const methods = matches.map(x => ({ name: x[1], line: clean.slice(0, x.index).split('\n').length })).sort(byName)
  return { path, plugin, methods, unresolved: (clean.match(/@PluginMethod\b/gu) ?? []).length - methods.length }
}

export function contractInventory(files, read) {
  const tsContracts = Object.entries(selected).map(([path, names]) => typeSurface(path, read(path), names))
  const nativeContracts = files.filter(x => x.path.startsWith(native) && javaStem.test(x.path.slice(native.length)))
    .map(({ path }) => javaSurface(path, read(path) ?? ''))
  return { schema: 1, tsContracts, nativeContracts,
    limitation: 'Bounded source declarations only. Type references, runtime argument parsing, opaque JSON payload internals and native behavior are not inferred.' }
}
