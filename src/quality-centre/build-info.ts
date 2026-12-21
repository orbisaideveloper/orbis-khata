import { Capacitor, registerPlugin } from '@capacitor/core'

const qaPackageId = 'com.orbisaideveloper.khata.tablettest'
const bridge = registerPlugin<{ qualityCentreBuildInfo(): Promise<unknown> }>('OrbisKhataOfflineBridge')

export async function readQualityBuildInfo() {
  if (Capacitor.getPlatform() !== 'android') return null
  try {
    const info = await bridge.qualityCentreBuildInfo()
    if (!info || typeof info !== 'object' || !('packageId' in info) || info.packageId !== qaPackageId ||
        !('apiLevel' in info) || typeof info.apiLevel !== 'number' || !Number.isSafeInteger(info.apiLevel) || info.apiLevel < 1) return null
    return { packageId: qaPackageId, apiLevel: info.apiLevel }
  } catch {
    return null
  }
}
