/** Old recipients never receive fields their exact-key validator cannot read. */
export function relayDatabaseInput(input: Record<string, unknown>) {
  return input.action==='pull' ? {action:'pull', id:input.id} : input
}

export function relayGatewayOutput(input: Record<string, unknown>, result: unknown): unknown {
  if (input.action==='list' && Array.isArray(result)) {
    return result.map(link=>link.module==='lottery' ? {...link,detailVersion:2} : link)
  }
  if (input.action!=='pull' || input.detailVersion===2 || !result) return result
  const envelope=result as { patch:{upsert:Record<string,unknown>[]} }
  return {...envelope,patch:{...envelope.patch,upsert:envelope.patch.upsert.map(({lotteryDetail,...row})=>row)}}
}
