export function checkControlCoverage(inventory, register, scenarioIds) {
  const problems = []
  const keys = new Set()
  for (const file of inventory.files) {
    for (const control of file.controls) {
      const key = file.source + '#' + control.id
      if (keys.has(key)) {
        problems.push('Duplicate control identity: ' + key)
        continue
      }
      keys.add(key)
      const mapping = register.mapped[key]
      const gap = register.knownGaps[key]
      if (mapping && gap) problems.push('Conflicting dispositions: ' + key)
      else if (mapping) {
        if (!Array.isArray(mapping) || !mapping.length || new Set(mapping).size !== mapping.length ||
            mapping.some(id => !scenarioIds.has(id))) problems.push('Invalid scenario mapping: ' + key)
      } else if (!gap || gap.occurrences !== control.occurrences ||
        !['unmapped', 'native'].includes(gap.kind) ||
        (gap.kind === 'native') !== (control.classification === 'native acceptance required')) {
        problems.push('Unregistered candidate or changed occurrence count: ' + key)
      }
    }
  }
  for (const key of [...Object.keys(register.knownGaps), ...Object.keys(register.mapped)]) {
    if (!keys.has(key)) problems.push('Stale disposition: ' + key)
  }
  return problems
}
