// Dedicated, member-only Shared Drive sink. No raw report touches the filesystem.
// https://developers.google.com/workspace/drive/api/reference/rest/v3/drives/get
// https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions/list
// https://developers.google.com/workspace/drive/api/guides/manage-uploads
import { createHash, randomUUID } from 'node:crypto'

const root = 'https://www.googleapis.com'
const fileId = /^[A-Za-z0-9_-]{5,180}$/
const email = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i
const memberRoles = new Set(['organizer', 'fileOrganizer', 'writer', 'commenter', 'reader'])
const maxReport = 4 * 1024 * 1024
const context = new WeakMap()
const fileFields = 'id,name,driveId,parents,mimeType,trashed,isAppAuthorized,appProperties,sha256Checksum,capabilities(canEdit)'

function blocked(code) {
  throw new Error('DRIVE_' + code)
}

function endpoint(path, params = {}) {
  const url = new URL(path, root)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  return url.toString()
}

async function read(request, url, phase, options) {
  let response
  try { response = await request(url, options) } catch { blocked(phase + '_TEMPORARY') }
  if (response?.status !== 'OK') {
    const known = ['DENIED', 'AUTH_FAILED', 'NOT_FOUND', 'TEMPORARY', 'API_ERROR', 'INVALID_RESPONSE']
    blocked(phase + '_' + (known.includes(response?.status) ? response.status : 'INVALID_RESPONSE'))
  }
  return response.data
}

function allowedReaders(value) {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  if (raw.length < 2 || raw.length > 12) blocked('APPROVED_USERS_REQUIRED')
  const emails = new Set()
  for (const item of raw) {
    if (typeof item !== 'string' || !email.test(item.trim()) || item.trim().length > 254) blocked('APPROVED_USERS_INVALID')
    emails.add(item.trim().toLowerCase())
  }
  if (emails.size !== raw.length) blocked('APPROVED_USERS_INVALID')
  return emails
}

// Access is authorized only when *every* effective permission is for an individually
// approved identity. A partial page, omitted list or deleted principal isn't proof.
async function verifyMembers(request, id, allowed, phase) {
  const result = await read(request, endpoint('/drive/v3/files/' + id + '/permissions', {
    supportsAllDrives: 'true', pageSize: '100', fields: 'nextPageToken,permissions(type,emailAddress,role,deleted,view)',
    includePermissionsForView: 'published',
  }), phase + '_ACL')
  if (!Array.isArray(result?.permissions) || !result.permissions.length || result.nextPageToken) blocked(phase + '_ACL_INCOMPLETE')
  const seen = new Set()
  for (const member of result.permissions) {
    const name = typeof member?.emailAddress === 'string' ? member.emailAddress.toLowerCase() : ''
    if (member?.deleted || member?.view || member?.type !== 'user' || !memberRoles.has(member.role) || !allowed.has(name)) blocked(phase + '_ACL_UNSAFE')
    seen.add(name)
  }
  if (seen.size !== allowed.size) blocked(phase + '_ACL_INCOMPLETE')
}

async function verifyDestination(request, folderId, allowed) {
  const folder = await read(request, endpoint('/drive/v3/files/' + folderId, {
    supportsAllDrives: 'true', fields: 'id,driveId,mimeType,trashed,capabilities(canAddChildren)',
  }), 'FOLDER')
  if (folder?.id !== folderId || !fileId.test(folder?.driveId ?? '') || folderId === folder.driveId ||
      folder.mimeType !== 'application/vnd.google-apps.folder' || folder.trashed !== false ||
      folder.capabilities?.canAddChildren !== true) blocked('FOLDER_NOT_AUTHORIZED_SHARED_DRIVE')
  const drive = await read(request, endpoint('/drive/v3/drives/' + folder.driveId, {
    fields: 'id,restrictions(driveMembersOnly)',
  }), 'RESTRICTIONS')
  if (drive?.id !== folder.driveId || drive.restrictions?.driveMembersOnly !== true) blocked('RESTRICTIONS_NOT_MEMBER_ONLY')
  await verifyMembers(request, drive.id, allowed, 'ROOT')
  await verifyMembers(request, folderId, allowed, 'FOLDER')
  return drive.id
}

export async function preflightDrive({ request, folderId, approvedReaders }) {
  if (typeof request !== 'function' || typeof folderId !== 'string' || !fileId.test(folderId)) blocked('PRIVATE_FOLDER_REQUIRED')
  const allowed = allowedReaders(approvedReaders)
  const driveId = await verifyDestination(request, folderId, allowed)
  const destination = Object.freeze({ status: 'PRIVATE_DESTINATION_VERIFIED' })
  context.set(destination, { request, folderId, driveId, allowed })
  return destination
}

function dayKey(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) blocked('DAY_INVALID')
  const moment = new Date(day + 'T00:00:00Z')
  if (!Number.isFinite(moment.valueOf()) || moment.toISOString().slice(0, 10) !== day) blocked('DAY_INVALID')
  return 'opa-001-khata-' + day
}

function sameTarget(file, { folderId, driveId, key }) {
  return fileId.test(file?.id ?? '') && file.name === key + '.json' && file.driveId === driveId &&
    file.mimeType === 'application/json' && file.trashed === false && file.isAppAuthorized === true &&
    file.appProperties?.['opa-day'] === key && file.parents?.length === 1 && file.parents[0] === folderId
}

function encodeReport(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) blocked('REPORT_INVALID')
  let json
  try { json = JSON.stringify(report) } catch { blocked('REPORT_INVALID') }
  if (typeof json !== 'string' || !json.startsWith('{')) blocked('REPORT_INVALID')
  const data = Buffer.from(json + '\n', 'utf8')
  if (data.length > maxReport) blocked('REPORT_TOO_LARGE')
  return data
}

const digest = bytes => createHash('sha256').update(bytes).digest('hex')

async function proveReadback(request, id, target, allowed, content) {
  const file = await read(request, endpoint('/drive/v3/files/' + id, {
    supportsAllDrives: 'true', fields: fileFields,
  }), 'READBACK')
  if (id !== file?.id || !sameTarget(file, target)) blocked('READBACK_WRONG_TARGET')
  await verifyMembers(request, id, allowed, 'READBACK')
  const bytes = await read(request, endpoint('/drive/v3/files/' + id, {
    supportsAllDrives: 'true', alt: 'media',
  }), 'READBACK', { format: 'bytes', maxBytes: maxReport })
  if (!(bytes instanceof Uint8Array) || bytes.length !== content.length || digest(bytes) !== digest(content)) blocked('READBACK_HASH_MISMATCH')
}

function buildUpload(metadata, content) {
  const boundary = 'orbis-' + randomUUID()
  return {
    headers: { 'content-type': 'multipart/related; boundary=' + boundary },
    body: Buffer.concat([
      Buffer.from('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
        JSON.stringify(metadata) + '\r\n--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'),
      content, Buffer.from('\r\n--' + boundary + '--\r\n'),
    ]),
  }
}

export async function deliverDrive({ request, destination, report, day }) {
  const trusted = context.get(destination)
  if (!trusted || trusted.request !== request) blocked('PREFLIGHT_REQUIRED')
  const { folderId, driveId, allowed } = trusted
  const key = dayKey(day)
  const content = encodeReport(report)
  // Validate again immediately before looking up a daily report: collection can
  // take time, and the owner must not change memberships during publication.
  if (await verifyDestination(request, folderId, allowed) !== driveId) blocked('DESTINATION_CHANGED')
  const target = { folderId, driveId, key }
  const existing = await read(request, endpoint('/drive/v3/files', {
    q: "'" + folderId + "' in parents and trashed = false and appProperties has { key='opa-day' and value='" + key + "' }",
    corpora: 'drive', driveId, spaces: 'drive', includeItemsFromAllDrives: 'true', supportsAllDrives: 'true',
    pageSize: '20', fields: 'nextPageToken,incompleteSearch,files(' + fileFields + ')',
  }), 'DAILY_LOOKUP')
  if (!Array.isArray(existing?.files) || existing.nextPageToken || existing.incompleteSearch === true || existing.files.length > 1) blocked('DAILY_LOOKUP_AMBIGUOUS')
  const previous = existing.files[0]
  if (previous) {
    if (!sameTarget(previous, target) || previous.capabilities?.canEdit !== true) blocked('DAILY_FILE_NOT_AUTHORIZED')
    await verifyMembers(request, previous.id, allowed, 'DAILY_FILE')
    if (previous.sha256Checksum === digest(content)) {
      await proveReadback(request, previous.id, target, allowed, content)
      return { status: 'VERIFIED' }
    }
  }
  const metadata = { name: key + '.json', mimeType: 'application/json', appProperties: { 'opa-day': key } }
  if (!previous) metadata.parents = [folderId]
  const sent = await read(request, endpoint('/upload/drive/v3/files' + (previous ? '/' + previous.id : ''), {
    supportsAllDrives: 'true', uploadType: 'multipart', fields: 'id',
  }), 'UPLOAD', { method: previous ? 'PATCH' : 'POST', ...buildUpload(metadata, content), retry: false })
  if (!fileId.test(sent?.id ?? '') || (previous && sent.id !== previous.id)) blocked('UPLOAD_WRONG_TARGET')
  await proveReadback(request, sent.id, target, allowed, content)
  return { status: 'VERIFIED' }
}
