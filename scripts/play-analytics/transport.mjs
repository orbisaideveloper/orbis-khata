import { isPlayBucket } from './bucket.mjs'
import { setTimeout as sleep } from 'node:timers/promises'

const allowed = new Map([
  ['playdeveloperreporting.googleapis.com', /^\/v1beta1\/apps\/com\.orbisaideveloper\.khata\/[A-Za-z]+MetricSet(?::query)?$/u],
  ['storage.googleapis.com', /^\/(?:download\/)?storage\/v1\/b\/([^/]+)\/o(?:\/[^/]+)?$/u],
  ['www.googleapis.com', /^\/drive\/v3\/files\/[A-Za-z0-9_-]+(?:\/permissions)?$/u],
  ['sheets.googleapis.com', /^\/v4\/spreadsheets\/[A-Za-z0-9_-]+(?:\/values:batch(?:Get|Update))?$/u],
])
const transient = new Set([408, 429, 500, 502, 503, 504])
const statusOf = status => {
  if (status === 401) return 'AUTH_FAILED'
  if (status === 403) return 'DENIED'
  if (status === 404) return 'NOT_FOUND'
  return transient.has(status) ? 'TEMPORARY' : 'API_ERROR'
}

async function limited(response, maxBytes) {
  const declared = response.headers.get('content-length')
  if (declared != null && Number(declared) > maxBytes) {
    await response.body?.cancel()
    return null
  }
  const chunks = []
  let size = 0
  for await (const part of response.body ?? []) {
    size += part.length
    if (size > maxBytes) return null
    chunks.push(part)
  }
  return Buffer.concat(chunks, size)
}

// Successful payloads stay in memory. Failure results never retain provider URLs,
// messages, headers, authorization data, response text, or exception objects.
export function requestWith({ token, fetcher = fetch, pause = sleep, budgetMs = 235_000, purpose = 'play', destinationId }) {
  if (typeof token !== 'string' || !/^[\x21-\x7E]{1,8192}$/u.test(token)) throw Error('OPA_AUTH_MISSING')
  const deadline = Date.now() + budgetMs
  return async (input, { method = 'GET', body, headers = {}, format = 'json', maxBytes = 512 * 1024, retry = method === 'GET' } = {}) => {
    let url
    try { url = new URL(input) } catch { return { status: 'INVALID_RESPONSE' } }
    const safeRead = method === 'GET' || (url.hostname === 'playdeveloperreporting.googleapis.com' && method === 'POST' && url.pathname.endsWith(':query'))
    const storage = url.hostname === 'storage.googleapis.com'
    if (storage && !isPlayBucket(allowed.get(url.hostname).exec(url.pathname)?.[1])) return { status: 'INVALID_RESPONSE' }
    const drive = url.hostname === 'www.googleapis.com'
    const sheets = url.hostname === 'sheets.googleapis.com'
    const prefix = '/v4/spreadsheets/' + destinationId
    const safeWrite = purpose === 'sheets' && sheets && method === 'POST' &&
      url.pathname === prefix + '/values:batchUpdate' && !url.search
    const sinkMatch = /^[A-Za-z0-9_-]{10,128}$/u.test(destinationId ?? '') &&
      ((drive && (url.pathname === '/drive/v3/files/' + destinationId ||
        url.pathname === '/drive/v3/files/' + destinationId + '/permissions') && !url.searchParams.has('alt')) ||
      (sheets && (url.pathname === prefix || url.pathname === prefix + '/values:batchGet' || safeWrite)))
    if ((purpose === 'sheets' ? !sinkMatch : purpose !== 'play' || drive || sheets) || url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
        !allowed.get(url.hostname)?.test(url.pathname) || (!safeRead && !safeWrite) ||
        !['json', 'bytes'].includes(format) || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 8 * 1024 * 1024) {
      return { status: 'INVALID_RESPONSE' }
    }
    const attempts = retry && safeRead ? 3 : 1
    for (let n = 0; n < attempts; n++) {
      const remaining = deadline - Date.now()
      if (remaining < 100) break
      let result = 'TEMPORARY'
      let retryAfter = 0
      try {
        const requestHeaders = new Headers(headers)
        requestHeaders.set('authorization', 'Bearer ' + token)
        let encoded = body
        if (body !== undefined && typeof body !== 'string' && !(body instanceof Uint8Array)) {
          requestHeaders.set('content-type', 'application/json')
          encoded = JSON.stringify(body)
        }
        const response = await fetcher(url, { method, body: encoded, headers: requestHeaders,
          redirect: 'error', signal: AbortSignal.timeout(Math.min(12_000, remaining)) })
        if (response.ok) {
          const data = await limited(response, maxBytes)
          if (data === null) return { status: 'INVALID_RESPONSE' }
          if (format === 'bytes') return { status: 'OK', data }
          try { return { status: 'OK', data: JSON.parse(data.toString('utf8')) } }
          catch { return { status: 'INVALID_RESPONSE' } }
        }
        result = statusOf(response.status)
        const header = response.headers.get('retry-after')
        if (header && /^\d+$/u.test(header)) retryAfter = Math.min(3_000, Number(header) * 1_000)
        if (header && !/^\d+$/u.test(header)) retryAfter = Math.max(0, Math.min(3_000, Date.parse(header) - Date.now())) || 0
        await response.body?.cancel()
      } catch {
        // No provider exception or body is exposed.
      }
      if (result !== 'TEMPORARY' || n + 1 === attempts) return { status: result }
      const backoff = Math.max(retryAfter, 350 * (2 ** n))
      if (Date.now() + backoff >= deadline) break
      await pause(backoff)
    }
    return { status: 'TEMPORARY' }
  }
}
