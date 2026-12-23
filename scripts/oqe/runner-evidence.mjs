import { resolve } from 'node:path'
export function vitestReceipt(report, expected, root) {
  if (report?.success !== true || !Array.isArray(report.testResults) || !expected.length ||
      report.numPendingTests || report.numTodoTests || report.numFailedTests) return false
  const files = new Map(report.testResults.map(row => [resolve(root,row.name),row.assertionResults]))
  return files.size === report.testResults.length && files.size === expected.length &&
    expected.every(path => {
      const rows=files.get(resolve(root,path))
      return Array.isArray(rows) && rows.length > 0 && rows.every(row=>row.status==='passed')
    })
}
