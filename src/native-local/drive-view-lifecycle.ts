// Shared by the backup hub and Daily Ledger recovery view. Keep each view's
// lifetime independent; neither can authorize work after its own cleanup.
export function createDriveViewLifecycle() {
  let active = false
  return {
    start: () => { active = true },
    stop: () => { active = false },
    live: () => active,
  }
}
