import assert from 'node:assert/strict'

export async function verifyRelayLimit(call, scope, existingRecipient) {
  const invite = (recipient, id = crypto.randomUUID(), target = scope) =>
    call({ action: 'invite', id, scope: target, recipient })
  const prefix = 'ORB-U-ZYXW'
  const ids = []
  for (const digit of '23456789ABCDEFGHJK') {
    ids.push(await invite(prefix + '234' + digit))
  }
  // One accepted relationship plus 18 pending invitations reserve 19 slots.
  const outcomes = await Promise.allSettled([invite(prefix + '2352'), invite(prefix + '2353')])
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1)
  const rejected = outcomes.find(result => result.status === 'rejected')
  assert.match(rejected.reason.message, /SHARE_LINK_LIMIT/)
  await assert.rejects(invite(prefix + '2354'), /SHARE_LINK_LIMIT/)

  const otherScope = { ...scope, party: crypto.randomUUID() }
  const shared = await invite(existingRecipient, undefined, otherScope)
  assert.deepEqual(await invite(existingRecipient, shared.id, otherScope), shared)
  await call({ action: 'revoke', id: ids[0].id })
  await invite(prefix + '2354')
}
