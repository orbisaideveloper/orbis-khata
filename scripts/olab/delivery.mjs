import { digest, json } from './objects.mjs'
import { planReport, targetId } from './report.mjs'

const envelope = (tag, key) => '['+tag+':'+key+':'
const signed = (tag, key, rows) => [envelope(tag,key)+digest(json(rows))+']', ...rows]
const entries = (lines, prefix) => lines.flatMap((line, index) => line.includes(prefix) ? [index] : [])
const equalAt = (lines, index, block) => lines.slice(index,index+block.length).join('\n') === block.join('\n')
const append = (block, key, kind) => ({
  status:'APPEND_ON_MATCHING_REVISION', key, marker:block[0], targetId, kind,
  text:'\n'+block.join('\n')+'\n',
})

const fingerprint = r => digest(json([r.repository,r.type,r.base,r.head,r.tree,r.counts,r.paths,r.hosted?.blueprint]))

function planAttempt(lines, attempts, attempt, key, kind) {
  if (attempts.length>1) return {status:'CONFLICT',key}
  if (!attempts.length) return append(attempt,key,kind)
  return equalAt(lines,attempts[0],attempt)
    ? {status:'ALREADY_PRESENT',key,marker:attempt[0]} : {status:'CONFLICT',key}
}

function reconcileLegacy(existing, report, previous, lines, attempts, attempt, key) {
  if (!previous) return {status:'LEGACY_RECONCILIATION_REQUIRED',key}
  if (planReport(existing,previous).status!=='ALREADY_PRESENT' ||
      fingerprint(previous)!==fingerprint(report)) return {status:'CONFLICT',key}
  return planAttempt(lines,attempts,attempt,key,'COMPACT_LEGACY_ATTEMPT')
}

/** Consumes only a makeHostedReport result from the verified GitHub lane. */
export function planDelivery(existing, report, previousLegacy = null) {
  if (!report.hosted) return planReport(existing,report)
  const legacy = planReport(existing,report)
  if (legacy.status !== 'APPEND_ON_MATCHING_REVISION') return legacy

  const lines = existing.split(/\r?\n/u)
  const { repository, head, base, tree, counts, paths, hosted } = report
  const key = digest(json([repository,head,report.type]))
  const summary = signed('OLAB_SUMMARY',key,[
    'Verified architecture summary (not independent hosted acceptance) • '+repository,
    'Selected source '+head+' / '+tree+' · compared with '+base,
    'Mapping '+counts.mapped+'/'+counts.changed+'; '+counts.views+' views; '+counts.modules+
      ' modules; '+counts.foundationRefs+' source anchors; '+counts.findings+' drift findings.',
    'Blueprint index SHA256 '+hosted.blueprint+'.',
    ...paths.map(row=>row.status+' '+(row.previous?row.previous+' → ':'')+row.path+
      ' ('+row.symbols+' symbols; '+row.unknowns+' unknown annotations)'),
  ])
  const attemptKey = digest(json([key,hosted.run,hosted.attempt]))
  const attempt = signed('OLAB_ATTEMPT',attemptKey,[
    'Verified attempt for '+head+' (summary '+key+').',
    'Run: https://github.com/'+repository+'/actions/runs/'+hosted.run+'/attempts/'+hosted.attempt,
    'Architecture artifact '+hosted.artifact+'; source recovery artifact '+hosted.recovery+'.',
    'Manifest SHA256 '+hosted.manifest+'; verification identity '+report.verification+'.',
  ])
  const summaries = entries(lines,envelope('OLAB_SUMMARY',key))
  const attempts = entries(lines,envelope('OLAB_ATTEMPT',attemptKey))
  const legacyForSource = lines.some(line=>line.startsWith('Selected source '+head+' / '))
  if (!summaries.length && legacyForSource) {
    return reconcileLegacy(existing,report,previousLegacy,lines,attempts,attempt,key)
  }
  if (summaries.length>1 || summaries.length===1 && !equalAt(lines,summaries[0],summary)) {
    return {status:'CONFLICT',key}
  }
  if (!summaries.length) {
    return attempts.length ? {status:'CONFLICT',key} : append([...summary,...attempt],key,'FIRST_SUMMARY')
  }
  return planAttempt(lines,attempts,attempt,key,'COMPACT_ATTEMPT')
}
