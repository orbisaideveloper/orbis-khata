export function checkAndroidRegister(catalog, browserIds, fileExists) {
  const findings = []
  const ids = new Set()
  for (const row of catalog.cases) {
    const { id, status, source, workflow, browserEvidence } = row
    if (ids.has(id)) findings.push('Duplicate Android acceptance ID: ' + id)
    ids.add(id)
    if (!Object.hasOwn(catalog.statusLegend, status)) findings.push('Invalid Android acceptance status: ' + id)
    for (const path of [source, workflow]) {
      if (path !== undefined && !fileExists(path)) findings.push('Missing Android acceptance evidence source: ' + id + ' (' + path + ')')
    }
    if (browserEvidence !== undefined && (!Array.isArray(browserEvidence) || !browserEvidence.length ||
        new Set(browserEvidence).size !== browserEvidence.length || browserEvidence.some(testId => !browserIds.has(testId)))) {
      findings.push('Invalid Android browser evidence references: ' + id)
    }
  }
  return findings
}
