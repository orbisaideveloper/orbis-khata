import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const folder = '1IqkWtLawMmsfvLVWZz_ewwMirYE92ssu'
const api = 'https://www.googleapis.com'

export async function archiveReport({ bytes, token, sha, runId, attempt, fetchImpl = fetch }) {
  if (!token || !/^[a-f0-9]{40}$/u.test(sha ?? '') || !/^\d+$/u.test(runId ?? '') || !/^\d+$/u.test(attempt ?? '')) {
    throw new Error('Drive archival requires a short-lived bearer and exact GitHub run identity')
  }
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 512000) throw new Error('Invalid sanitized manifest length')
  const digest = createHash('sha256').update(bytes).digest('hex')
  async function send(url, options) {
    const response = await fetchImpl(api + url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { ...options?.headers, authorization: 'Bearer ' + token } })
    if (!response.ok) throw new Error('Drive request failed with HTTP ' + response.status)
    return response
  }
  const name = `khata-web-e2e-${sha}-${runId}-${attempt}.json`
  const query = new URLSearchParams({
    q: `'${folder}' in parents and name = '${name}' and trashed = false`,
    fields: 'files(id)', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true',
  })
  const listed = await (await send('/drive/v3/files?' + query)).json()
  if (!Array.isArray(listed.files) || listed.files.length > 1) throw new Error('Invalid or duplicate Drive archive listing')
  let id = listed.files[0]?.id
  if (!id) {
    const boundary = 'orbis-' + digest
    const metadata = JSON.stringify({ name, parents: [folder], mimeType: 'application/json', appProperties: { sha256: digest } })
    const body = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Type: application/json\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n`),
      bytes, Buffer.from(`\r\n--${boundary}--\r\n`)])
    const response = await send('/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id', {
      method: 'POST', headers: { 'content-type': 'multipart/related; boundary=' + boundary }, body,
    })
    id = (await response.json()).id
  }
  if (!/^[A-Za-z0-9_-]{3,}$/u.test(id ?? '')) throw new Error('Drive did not return a usable file ID')
  const media = await send('/drive/v3/files/' + id + '?alt=media&supportsAllDrives=true')
  const verified = createHash('sha256').update(Buffer.from(await media.arrayBuffer())).digest('hex')
  if (verified !== digest) throw new Error('Drive readback checksum mismatch')
  return { url: 'https://drive.google.com/file/d/' + id + '/view', sha256: digest }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const bytes = await readFile(process.argv[2])
    const manifest = JSON.parse(bytes)
    const { GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, KHATA_E2E_DRIVE_ACCESS_TOKEN } = process.env
    if (GITHUB_REPOSITORY !== 'orbisaideveloper/orbis-khata' || manifest.sha !== GITHUB_SHA ||
        manifest.runId !== GITHUB_RUN_ID || manifest.attempt !== GITHUB_RUN_ATTEMPT) throw new Error('Manifest does not match this run')
    console.log(JSON.stringify(await archiveReport({ bytes, token: KHATA_E2E_DRIVE_ACCESS_TOKEN, sha: GITHUB_SHA,
      runId: GITHUB_RUN_ID, attempt: GITHUB_RUN_ATTEMPT })))
  } catch (error) {
    console.error('Drive archive failed:', error instanceof Error ? error.message : 'unknown error')
    process.exitCode = 1
  }
}
