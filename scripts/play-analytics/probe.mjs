import { isPlayBucket } from './bucket.mjs'

const target = 'stats/store_performance/store_performance_com.orbisaideveloper.khata_202611_country.csv'
const maxMetadataBytes = 8192
const errorCodes = new Map([
  ['SERVICE_DISABLED', 'API_DISABLED'],
  ['accessNotConfigured', 'API_DISABLED'],
  ['USER_PROJECT_DENIED', 'CONSUMER_PROJECT_DENIED'],
  ['ACCESS_TOKEN_SCOPE_INSUFFICIENT', 'SCOPE_DENIED'],
  ['insufficientPermissions', 'PERMISSION_DENIED'],
  ['ACCOUNT_STATE_INVALID', 'ACCOUNT_STATE_INVALID'],
])

async function boundedJson(response) {
  const reader = response.body?.getReader()
  if (!reader) return null
  try {
    const decoder = new TextDecoder()
    let size = 0
    let data = ''
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxMetadataBytes) return null
      data += decoder.decode(value, { stream: true })
    }
    return JSON.parse(data + decoder.decode())
  } catch {
    return null
  } finally {
    await reader.cancel().catch(() => {})
  }
}

function deniedReason(error) {
  const candidates = [error?.details, error?.errors].filter(Array.isArray).flat()
  const known = candidates.map(entry => errorCodes.get(entry?.reason)).find(Boolean)
  if (known) return known
  return typeof error?.message === 'string' && /\bstorage\.objects\.get\b/u.test(error.message)
    ? 'OBJECT_READ_DENIED' : 'DENIED_UNCLASSIFIED'
}

export async function probeBulkMetadata({ bucket, token, reviewed, request = fetch }) {
  if (reviewed !== 'true' || !isPlayBucket(bucket) || !token) return { status: 0, reason: 'CONFIG_INVALID' }
  const url = 'https://storage.googleapis.com/storage/v1/b/' + encodeURIComponent(bucket)
    + '/o/' + encodeURIComponent(target) + '?fields=size'
  try {
    const response = await request(url, {
      method: 'GET',
      headers: { authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    const { status } = response
    if (status === 403) return { status, reason: deniedReason((await boundedJson(response))?.error) }
    if (status === 200) {
      const { size } = (await boundedJson(response)) ?? {}
      const valid = typeof size === 'string' && /^\d{1,20}$/u.test(size)
      return { status, reason: valid ? 'OBJECT_METADATA_OK' : 'INVALID_METADATA' }
    }
    await response.body?.cancel()
    if (status === 401) return { status, reason: 'AUTH_FAILED' }
    if (status === 404) return { status, reason: 'OBJECT_NOT_FOUND' }
    return { status, reason: 'UNEXPECTED_STATUS' }
  } catch {
    return { status: 0, reason: 'REQUEST_FAILED' }
  }
}
