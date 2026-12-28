// The same fail-closed local receipt contract is consumed by the runner and
// the Test APK signing evidence embedder. No gate can be dropped silently.
export const requiredLocalGates=Object.freeze([
  'quality-static-preflight','registry-self-test','populated-host-upgrade',
  'feature-map','changed-code-mapping','control-inventory','registered-browser-discovery',
  'unit-and-security-regressions','typecheck','isolated-http-security','isolated-sql-security',
  'isolated-durable-rpc',
])
export function verifyLocalGateReceipt(local,sha,tree){
  return local?.sha===sha&&local.tree===tree&&local.localGate==='PASS'&&local.exactTreeUnchanged===true&&
    Array.isArray(local.results)&&local.results.length===requiredLocalGates.length&&
    requiredLocalGates.every(id=>local.results.filter(row=>row.id===id&&row.verdict==='PASS'&&row.exitCode===0).length===1)
}
