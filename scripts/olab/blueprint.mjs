import { createHash } from 'node:crypto'

const order = (a, b) => a < b ? -1 : a > b ? 1 : 0
const by = (key) => (a, b) => order(String(a?.[key]), String(b?.[key]))
const hashId = (key) => createHash('sha256').update(key).digest('hex').slice(0, 24)
const unique = (items) => [...new Set(items)].sort(order)
const list = (value) => Array.isArray(value) ? value : []
const md = (value) => String(value ?? '').replace(/[&<>]/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;'})[x]).replace(/[\\`*_[\]|]/g, '\\$&').replace(/[\r\n]/g, ' ')
const link = (label, href) => '[' + md(label) + '](' + href + ')'
const status = new Set(['source-observed', 'planned', 'deferred', 'unknown'])
const policy = 'Deterministic source index. Static declarations and reviewed narratives are not execution evidence. See the separate snapshot manifest for commit/tree, hashes, and verification.'

const views = {
  B01: ['System context', /^(src\/(?:main|App)|capacitor\.config|android\/app\/src\/main\/AndroidManifest|supabase\/config|\.github\/workflows\/latest-source)/u],
  B02: ['Containers and delivery', /^(?:\.github\/workflows\/|android\/.*\.gradle|vite\.config|capacitor\.config|supabase\/config)/u],
  B03: ['Components, routes and handlers', /^(?:src\/(?:App\.tsx|EntryApp\.tsx|main\.tsx)|scripts\/omair\/control-features\.json$)/u],
  B04: ['Data and persistence ownership', /^(?:supabase\/migrations\/|src\/local-db\/.*(?:schema|repository)|src\/sync\/(?:encrypted-record|durable-outbox))/u],
  B05: ['Runtime sequences and data flows', /^(?:src\/(?:auth\/useAccount|native-local\/runtime|sync\/(?:company-transfer|financial-backup)|accounting\/(?:api|server-gateway)))/u],
  B06: ['API and native contracts', /^(?:src\/.*(?:contract|protocol)\.|supabase\/functions\/[^/]+\/index\.ts$|android\/app\/src\/main\/java\/.*(?:Bridge|Identity)\.java$)/u],
  B07: ['Trust boundaries and authorization', /^(?:src\/(?:auth\/(?:useAccount|customer-session|security-settings)|accounting\/gateway-admission|offline-batch\/offline-authority)|android\/app\/src\/main\/AndroidManifest)/u],
  B08: ['Quality, tests and controls', /^(?:scripts\/omair\/registry\.json$|scripts\/web-e2e\/(?:acceptance|controls|inventory|test-with-change|change-evidence)|tests\/registry\/|\.github\/workflows\/(?:quality|full-web-e2e|android)\.yml)/u],
  B09: ['Operations and recovery', /^(?:scripts\/lsre|scripts\/verify-(?:production|concurrency)|\.github\/workflows\/(?:latest-source|dependency-recovery|customer-health|play-analytics)|src\/sync\/(?:account-recovery|drive-backup))/u],
  B10: ['Architecture decisions and future integration', /^(?:docs\/DECISIONS|docs\/architecture\/|src\/sync\/protocol\.ts$)/u],
}

function moduleOf(path) {
  const [first, second, third] = path.split('/')
  if (!second) return '(repository root)'
  if (['src', 'vendor', 'supabase'].includes(first)) return third ? first + '/' + second : first + '/(entry)'
  if (first === 'android' && second === 'app') return 'android/app'
  if (first === '.github') return '.github/' + second
  return first
}

function graphSummary(graph, modules) {
  const pairs = new Map()
  for (const e of list(graph?.edges)) {
    const from = modules.get(e.from) ?? modules.get(String(e.from).split('#')[0])
    const to = modules.get(e.to) ?? modules.get(String(e.to).split('#')[0])
    const certainty = e.certainty ?? 'unknown'
    if (!from || !to || from === to) continue
    const key = JSON.stringify([from,to,certainty])
    pairs.set(key, (pairs.get(key) ?? 0) + 1)
  }
  return [...pairs.entries()].sort(([a],[b]) => order(a,b)).map(([k,count]) => {
    const [from,to,certainty] = JSON.parse(k)
    return {from,to,certainty,count}
  })
}

function reviewedRows(reviewed, id, sourceLink, warnings) {
  const entries = list(reviewed?.views?.[id]).slice().sort(by('id'))
  const seen = new Set()
  return entries.flatMap((r) => {
    if (!r || typeof r.id !== 'string' || !/^[A-Z][A-Z0-9-]*$/u.test(r.id) || seen.has(r.id) || !status.has(r.status)) {
      warnings.add(id + ': invalid or duplicate reviewed entry')
      return []
    }
    seen.add(r.id)
    const refs = unique(list(r.refs).map(String))
    if (r.status === 'source-observed' && !refs.length) warnings.add(r.id + ': missing source evidence')
    const related = refs.map(path => {
      const rendered = sourceLink(path)
      if (!rendered) warnings.add(r.id + ': stale source reference ' + path)
      return rendered ?? md(path) + ' (not present in source)'
    })
    return [
      '### ' + md(r.id) + ' · ' + md(r.title),
      '',
      '**Status:** ' + r.status + '. ' + md(r.statement),
      ...(related.length ? ['', 'Source: ' + related.join(', ')] : []),
      ...(list(r.sequence).length
        ? ['', 'Reviewed sequence (not a trace):', ...r.sequence.map((s, i) => (i + 1) + '. ' + md(s))]
        : []),
      '',
    ]
  })
}

function boundaryDiagram(reviewed, id, sourceLink, warnings) {
  const shape = reviewed?.diagrams?.[id]
  if (!shape) return []
  const nodes = list(shape.nodes).slice().sort(by('id'))
  const edges = list(shape.edges).slice().sort(by('id'))
  const safeId = (key) => typeof key === 'string' && /^[A-Z][A-Z0-9_]*$/u.test(key)
  const safeLabel = (label) => String(label ?? '').replace(/[^A-Za-z0-9 ._()+/-]/g, ' ').trim().slice(0, 100)
  const keys = new Set(nodes.map(n => n?.id))
  if (nodes.length > 12 || edges.length > 20 || nodes.length !== keys.size || nodes.some(n => !safeId(n?.id))) {
    warnings.add(id + ': invalid or oversized diagram; use a smaller reviewed boundary view')
    return []
  }
  const chart = nodes.map(n => '  '+n.id+'["'+safeLabel(n.label)+'"]')
  const lines = []
  const edgeIds = new Set()
  for (const e of edges) {
    if (!safeId(e?.id) || edgeIds.has(e.id) || !keys.has(e.from) || !keys.has(e.to) || !status.has(e.status)) {
      warnings.add(id + ': invalid or duplicate reviewed diagram edge')
      continue
    }
    edgeIds.add(e.id)
    const refs = unique(list(e.refs).map(String))
    const links = refs.map(p => sourceLink(p))
    if (refs.length === 0 || links.some(x => !x)) {
      warnings.add(id + ': missing or stale diagram evidence for ' + e.id)
      continue
    }
    const arrow = e.status === 'source-observed' ? ' --> ' : ' -.-> '
    chart.push('  '+e.from+arrow+e.to)
    lines.push('- '+md(e.from)+' → '+md(e.to)+' · '+e.status+' · '+md(e.label)+' · '+links.join(', '))
  }
  return ['## Reviewed boundaries','',
    'Only reviewed, referenced edges are shown. Solid lines are source-observed; dashed lines are not active claims.', '',
    '```mermaid','flowchart LR',...chart,'```','',...lines,'']
}

function moduleDoc(name, members, pairs, moduleDocs) {
  const out = ['# ' + md(name), '', '[B03 · components](../B03.md)', '',
    members.length + ' tracked paths in this group. Parser levels and unresolved relationships are reported, not upgraded to runtime claims.', '']
  const dependents = pairs.filter(e => e.from === name || e.to === name)
  if (dependents.length) {
    out.push('## Cross-module relationships', '')
    for (const {from,to,certainty,count} of dependents) {
      const peer = from === name ? to : from
      out.push('- ' + (from === name ? 'Outgoing → ' : 'Incoming ← ') +
        link(peer, moduleDocs.get(peer).split('/').at(-1)) + ' · ' + md(certainty) + ' · ' + count + ' recorded edges')
    }
    out.push('')
  }
  for (const f of members) {
    out.push('<a id="' + f.anchor + '"></a>', '## ' + md(f.path), '',
      'Language: ' + md(f.language ?? 'unclassified') + ' · extraction: ' + md(f.level ?? 'inventory-only') + '.',
      ...(f.oid ? ['Blob: `' + f.oid + '`.'] : []), '')
    for (const s of f.symbols) {
      out.push('<a id="' + s.anchor + '"></a>', '- **' + md(s.name) + '** · ' + md(s.kind) +
        (s.start > 0 ? ' · lines ' + s.start + '–' + s.end : ''))
    }
    if (f.symbols.length) out.push('')
    for (const u of f.unknowns) out.push('- Unknown/unsupported: ' + md(u))
    if (f.unknowns.length) out.push('')
  }
  return out.join('\n') + '\n'
}

/** Render a split, deterministic blueprint. No reads or execution beyond the provided source facts. */
export function renderBlueprint({files, graph, registries = {}, reviewed = {}, foundation = []}) {
  const ordered = files.slice().sort(by('path'))
  const modules = new Map(ordered.map(f => [f.path, moduleOf(f.path)]))
  const groups = new Map(unique([...modules.values()]).map(name => [name, []]))
  const moduleDocs = new Map([...groups.keys()].map(name => [name, 'modules/m-' + hashId(name) + '.md']))
  const lookup = new Map()
  const result = {}
  const warnings = new Set()
  for (const f of ordered) {
    const mod = modules.get(f.path)
    const symbols = list(f.symbols).slice().sort(by('id')).map(s => ({
      id: s.id, name: s.name, kind: s.kind, start: s.start, end: s.end,
      anchor: 's-' + hashId(JSON.stringify([f.path,s.id])),
    }))
    if (lookup.has(f.path)) throw new Error('Duplicate source path in blueprint input: ' + f.path)
    if (new Set(symbols.map(s => s.id)).size !== symbols.length) throw new Error('Duplicate source symbol in blueprint input: ' + f.path)
    const data = {path:f.path, oid:f.oid, language:f.language, level:f.level, symbols,
      unknowns:unique(list(f.unknowns).map(String)), link:moduleDocs.get(mod), anchor:'p-' + hashId(f.path)}
    groups.get(mod).push(data)
    lookup.set(f.path, data)
  }
  const sourceLink = (p) => lookup.has(p) ? link(p, lookup.get(p).link + '#' + lookup.get(p).anchor) : undefined
  const pairs = graphSummary(graph, modules)
  for (const [name, members] of groups) result[moduleDocs.get(name)] = moduleDoc(name, members, pairs, moduleDocs)
  const overview = ['# ORBIS Khata · Living Architecture', '', policy, '', '## Approved blueprint view index', '']
  const features = list(registries['scripts/omair/registry.json']?.features).slice().sort(by('id'))
  const controls = registries['scripts/web-e2e/controls.json']
  const filesWithControls = list(controls?.files)
  const identities = new Set(filesWithControls.flatMap(f => list(f.controls).map(c => JSON.stringify([f.source,c.id]))))
  const scenarios = list(registries['scripts/web-e2e/acceptance.json']?.scenarios)
  for (const [id, [title, select]] of Object.entries(views)) {
    overview.push('- ' + link(id + ' · ' + title, id + '.md'))
    const out = ['# ' + id + ' · ' + title, '', '[Blueprint index](README.md)', '', policy, '',
      ...boundaryDiagram(reviewed, id, sourceLink, warnings),
      '## Reviewed narrative', '', ...reviewedRows(reviewed, id, sourceLink, warnings)]
    if (id === 'B01') out.push('## Source navigation', '',
      '```mermaid', 'flowchart TD', '  system["Khata source"] --> boundaries["B02 · containers"]',
      '  boundaries --> components["B03 · modules and components"]',
      '  components --> symbols["Module pages · exact source symbols"]', '```', '')
    if (id === 'B03') {
      out.push('## Source modules', '')
      for (const [name, members] of groups) out.push('- ' + link(name,moduleDocs.get(name)) + ' · ' + members.length + ' tracked paths')
      out.push('', '## OMAIR feature groups', '')
      for (const f of features) {
        const refs = unique(Object.values(f.domains ?? {}).flatMap(d => list(d.refs).map(r => r.path)).filter(p => lookup.has(p)))
        out.push('- **' + md(f.id) + '** · technical status: ' + md(f.technicalStatus ?? 'unrecorded') +
          (refs.length ? ' · ' + refs.map(sourceLink).join(', ') : ''))
      }
      out.push('')
    }
    if (id === 'B06') out.push('## Extracted wire surfaces', '',
      '[Contract inventory](../contract-inventory.json): typed fields and bounded Capacitor signatures; not runtime compatibility certification.', '')
    if (id === 'B08') {
      out.push('## Registry counts (not execution)', '',
        '- OMAIR feature groups: ' + features.length, '- Stable source/control identities: ' + identities.size,
        '- Registered browser scenario rows: ' + scenarios.length, '',
        'Current Test-with-Change and hosted gates remain authoritative for their own scopes.', '')
    }
    const relatedFoundation = foundation.filter(row => row.views.includes(id))
    if (relatedFoundation.length) {
      out.push('## OFRA foundation evidence', '', 'Source observations only; the [structured register](../foundation.json) preserves field details, gaps and exact anchor lines.', '')
      for (const row of relatedFoundation) {
        const refs = row.refs.map(ref => sourceLink(ref.path) ?? md(ref.path))
        out.push('- **' + md(row.id) + ' · ' + md(row.title) + '**: ' + md(row.statement),
          '  Source: ' + refs.join(', ') + '. Gap: ' + md(row.gap))
      }
      out.push('')
    }
    const selected = ordered.filter(f => select.test(f.path))
    out.push('## Tracked source inventory', '', selected.length + ' path(s) selected by this structural view.', '')
    for (const f of selected) out.push('- ' + sourceLink(f.path))
    out.push('')
    result[id + '.md'] = out.join('\n') + '\n'
  }
  overview.push('', 'Machine-readable navigation and stale reviewed-reference findings: [blueprint-index.json](blueprint-index.json).', '')
  result['README.md'] = overview.join('\n')
  result['blueprint-index.json'] = JSON.stringify({
    schema:1,
    views:Object.entries(views).map(([id,[title]]) => ({id,title,page:id+'.md'})),
    modules:[...groups.entries()].map(([id, members]) => ({id,page:moduleDocs.get(id),files:members.map(f => ({
      path:f.path,anchor:f.anchor,symbols:f.symbols.map(s => ({id:s.id,anchor:s.anchor})),
    }))})),
    crossModule:pairs,
    warnings:unique(warnings),
  }, null, 2) + '\n'
  return result
}
