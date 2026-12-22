// Select evidence for the exact organization and current browser document.
// Playwright request.timing().startTime and document performance.timeOrigin
// are milliseconds since the Unix epoch (unlike performance.now()).
export function currentWorkspaceRead(reads, organizationId, documentOrigin) {
  if (!Number.isFinite(documentOrigin) || documentOrigin < 0) throw Error('WORKSPACE_DOCUMENT_ORIGIN_INVALID')
  const current = reads.filter(r => r.organizationId === organizationId &&
    Number.isFinite(r.startedAt) && r.startedAt >= documentOrigin && r.startedAt > 0)
  // Arrival order is not the order of initiation. Never select an old late read.
  return current.sort((a,b) => b.startedAt-a.startedAt)[0] ?? null
}
