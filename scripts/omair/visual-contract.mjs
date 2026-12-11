import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'

const MAX_BYTES = 2 * 1024 * 1024
const MAX_DIMENSION = 2048
const HEX_SHA256 = /^[a-f0-9]{64}$/u
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export const auditProfiles = [
  { id: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true },
  { id: 'tablet-viewport', width: 1024, height: 768, isMobile: false, hasTouch: true },
  { id: 'desktop', width: 1366, height: 900, isMobile: false, hasTouch: false },
]
export const auditLocales = { en: 'en-IN', bn: 'bn-IN', hi: 'hi-IN' }
export const fixtureVersion = 'daily-business-v1-2026-12-08-writable-actions-r2'
export const fixtureTime = '2026-12-08T08:00:00Z'
export const approvedPackage = {
  name: 'ORBIS-Daily-Ledger-Approved-Design-V1-LOCKED.zip',
  sha256: '653c81b556a14f8fac50a9b9c6e556eb5b5871aaab14442cb0ca7a85c1ee41ea',
}

/** Never resize or crop an approved file. A different image contract is incomparable. */
export function pngSize(bytes) {
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) ||
      bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('Reference is not a PNG with a valid IHDR')
  }
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
  if (![width, height].every(number => number > 0 && number <= MAX_DIMENSION)) {
    throw new Error('PNG exceeds bounded pixel dimensions')
  }
  return {width, height}
}

export function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex') }

async function readBoundedFile(path) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Reference size or type rejected')
    const bytes = Buffer.alloc(stat.size + 1)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    if (offset !== stat.size) throw new Error('Reference changed while reading')
    return bytes.subarray(0, offset)
  } finally { await handle.close() }
}


async function pinnedFile(directory, pin) {
  if (!directory) throw new Error('Owner-approved reference directory not provisioned')
  if (!pin || !HEX_SHA256.test(pin.sha256) || typeof pin.path !== 'string' || isAbsolute(pin.path) ||
      pin.path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('Missing or invalid owner-approved reference pin')
  }
  const root = await realpath(directory)
  const candidate = await realpath(resolve(root, pin.path))
  const within = relative(root, candidate)
  if (!within || within.startsWith('..' + sep) || within === '..' || isAbsolute(within)) {
    throw new Error('Reference escapes the approved directory')
  }
  const bytes = await readBoundedFile(candidate)
  if (sha256(bytes) !== pin.sha256) throw new Error('Owner-approved reference SHA-256 mismatch')
  return bytes
}

export async function readApprovedPreview(directory, pin) {
  return (await pinnedFile(directory,pin)).toString('utf8')
}

export async function readReference(directory, golden) {
  const bytes = await pinnedFile(directory,golden)
  const dimensions = pngSize(bytes)
  if (dimensions.width !== golden.width || dimensions.height !== golden.height) {
    throw new Error('Pinned PNG dimensions do not match the declared source')
  }
  return bytes
}

/** A source hash does not establish locale, fixture state, viewport, or capture conditions. */
export function matchReference(pins, actual) {
  return pins.find(pin => pin.comparable === true &&
    ['profile','language','state','width','height','dpr','fixture','fontContract','chromiumVersion','platform'].every(key =>
      typeof actual[key] !== 'undefined' && pin[key] === actual[key]))
}

export function inspectLayout(layout) {
  const findings = []
  if (layout.pageWidth > layout.windowWidth + 1) findings.push('horizontal-overflow')
  if (!layout.header || !layout.footer || !layout.main) return [...findings, 'shell-anchor-missing']
  if (layout.header.top < 0 || layout.header.top > 24) findings.push('header-not-near-top')
  if (Math.abs(layout.footer.bottom - layout.windowHeight) > 2) findings.push('footer-not-at-bottom')
  if (layout.header.bottom > layout.main.top + 2) findings.push('header-overlaps-content')
  if (layout.main.bottom > layout.footer.top + 2) findings.push('content-region-overlaps-footer')
  if (!layout.heading?.fontFamily || !layout.heading?.fontSize) findings.push('heading-typography-not-measured')
  if (layout.whiteCanvas !== true) findings.push('canvas-not-measured-white')
  return findings
}

/** Pure, exact RGBA comparison. Tested independently; also serialized into the evidence browser page. */
export function comparePixels(expected, actual) {
  if (!expected.length || expected.length !== actual.length || expected.length % 4 !== 0) {
    throw new Error('Incomparable RGBA buffers')
  }
  let changedPixels = 0
  const diff = new Uint8ClampedArray(expected.length)
  for (let i = 0; i < expected.length; i += 4) {
    const changed = expected[i] !== actual[i] || expected[i + 1] !== actual[i + 1] ||
      expected[i + 2] !== actual[i + 2] || expected[i + 3] !== actual[i + 3]
    if (changed) {
      changedPixels++
      diff[i] = 255
      diff[i + 2] = 64
    } else {
      const gray = Math.round((actual[i] + actual[i + 1] + actual[i + 2]) / 6)
      diff[i] = gray
      diff[i + 1] = gray
      diff[i + 2] = gray
    }
    diff[i + 3] = 255
  }
  return {changedPixels, comparedPixels: expected.length / 4, diff}
}
