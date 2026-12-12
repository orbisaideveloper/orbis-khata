import assert from 'node:assert/strict'
import test from 'node:test'
import { javaSurface, typeSurface } from './contracts.mjs'

test('keeps source wire union and field types but never copies function bodies or initializers', () => {
  const result = typeSurface('contract.ts', `
export type Packet = Readonly<{ action: 'read'; cursor?: string }> | { action: 'write'; operationId: string }
export function check(value: unknown, limit = "hidden initializer"): boolean { throw "hidden body" }
`, ['Packet', 'check', 'Unknown'])
  const packet = result.contracts.find(x => x.name === 'Packet')
  assert.equal(packet.shape.form, 'union')
  assert.deepEqual(packet.shape.members[0].fields[1], { name: 'cursor', optional: true, type: 'string' })
  assert.deepEqual(result.missing, ['Unknown'])
  assert.doesNotMatch(JSON.stringify(result), /hidden/)
})

test('native scanner reports supported declarations, ignores comments, leaves unsupported attached methods explicit', () => {
  const result = javaSurface('Bridge.java', `
@CapacitorPlugin(name = "Bridge")
/* @PluginMethod public void fake(PluginCall call) {} */
@PluginMethod
public synchronized void actual(PluginCall call) {}
// @PluginMethod public void fakeTwo(PluginCall call) {}
@PluginMethod
protected void unsupported(PluginCall call) {}
`)
  assert.equal(result.plugin, 'Bridge')
  assert.deepEqual(result.methods.map(x => x.name), ['actual'])
  assert.equal(result.unresolved, 1)
})
