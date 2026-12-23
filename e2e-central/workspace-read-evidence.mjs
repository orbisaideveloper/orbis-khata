// Select evidence for the exact organization and current browser document.
// Playwright request.timing().startTime and document performance.timeOrigin
// are milliseconds since the Unix epoch (unlike performance.now()).
export function currentWorkspaceRead(reads, organizationId, documentOrigin) {
  if (!Number.isFinite(documentOrigin) || documentOrigin < 0) throw Error('WORKSPACE_DOCUMENT_ORIGIN_INVALID')
  const current = reads.filter(r => r.organizationId === organizationId &&
    Number.isFinite(r.startedAt) && r.startedAt >= documentOrigin && r.startedAt > 0)
  // Arrival order is not the order of initiation. Never select an old late read.
  const latest = current.sort((a,b) => b.startedAt-a.startedAt || (b.order??0)-(a.order??0))[0]
  if(!latest || latest.pending) return null
  if(reads.some(r=>r.organizationId===organizationId&&r.pending&&(r.order??0)>(latest.order??0)&&
    (!Number.isFinite(r.startedAt)||r.startedAt<=0||r.startedAt>=documentOrigin)))return null
  return latest
}
