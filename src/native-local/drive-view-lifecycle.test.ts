import { expect, it } from 'vitest'
import { createDriveViewLifecycle } from './drive-view-lifecycle'

it('keeps backup views isolated and blocks late work after cleanup', () => {
  const hub = createDriveViewLifecycle()
  const recovery = createDriveViewLifecycle()
  expect(hub.live()).toBe(false)
  expect(recovery.live()).toBe(false)
  hub.start()
  expect(hub.live()).toBe(true)
  expect(recovery.live()).toBe(false)
  recovery.start()
  hub.stop()
  expect(hub.live()).toBe(false)
  expect(recovery.live()).toBe(true)
  recovery.stop()
  expect(recovery.live()).toBe(false)
  hub.start()
  expect(hub.live()).toBe(true)
  expect(recovery.live()).toBe(false)
})
