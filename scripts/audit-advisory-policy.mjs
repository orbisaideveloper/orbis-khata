// Strict dependency policy: do not silently renew dated vulnerability exceptions.
// Production and development dependencies must both have zero current advisories.
export function evaluateAudit(report) {
  if (report?.error || !report?.metadata?.vulnerabilities || !report?.vulnerabilities ||
      typeof report.vulnerabilities !== 'object' || Array.isArray(report.vulnerabilities))
    return {ok:false, message:'Missing or invalid audit data'};
  const entries = Object.keys(report.vulnerabilities);
  const total = report.metadata.vulnerabilities.total;
  if (!Number.isInteger(total) || total < 0)
    return {ok:false, message:'Invalid audit total'};
  if (entries.length)
    return {ok:false, message:'Unpatched dependency advisories: '+entries.join(', ')};
  if (total !== 0)
    return {ok:false, message:'Inconsistent audit totals'};
  return {ok:true, exception:false, message:'No vulnerabilities'};
}
