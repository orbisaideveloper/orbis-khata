import { isNativeApp } from './platform'

export function canShareFile(file: File | null) {
  return Boolean(file && (isNativeApp() || (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] }))))
}

export async function shareFile(file: File, title: string) {
  if (!isNativeApp()) return navigator.share({ files: [file], title })
  const { Share } = await import('@capacitor/share')
  const { uri } = await cacheDocument(file)
  await Share.share({ title, files: [uri] })
}

function documentExtension(mime: string, name: string) {
  if (mime === 'application/pdf' && /\.pdf$/iu.test(name)) return '.pdf'
  if (mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' && /\.xlsx$/iu.test(name)) return '.xlsx'
  return ''
}

function cacheFilename(file: File) {
  const sanitized = file.name.replace(/[^\p{L}\p{M}\p{N}._-]/gu, '-')
  // Keep typed document extensions intact, and fit Android's byte-based segment limit.
  const extension = documentExtension(file.type, sanitized)
  const stem = extension ? sanitized.slice(0, -extension.length) : sanitized
  const encoder = new TextEncoder()
  let clipped = '', bytes = extension.length
  for (const character of stem) {
    bytes += encoder.encode(character).length
    if (bytes > 240 || clipped.length + character.length + extension.length > 110) break
    clipped += character
  }
  return (clipped && clipped !== '.' && clipped !== '..' ? clipped : 'document') + extension
}

export async function cacheDocument(file: File) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('FILE_READ_FAILED'))
    reader.onload = () => {
      const result = reader.result
      if (typeof result !== 'string' || !result.startsWith('data:')) {
        reject(new Error('FILE_READ_FAILED'))
        return
      }
      const comma = result.indexOf(',')
      if (comma < 0) { reject(new Error('FILE_READ_FAILED')); return }
      resolve(result.slice(comma + 1))
    }
    reader.readAsDataURL(file)
  })
  const safeName = cacheFilename(file)
  // Cache is private and excluded from backup. Keep the file after chooser return:
  // the receiving application may still be reading the granted content URI.
  const path = 'shares/' + crypto.randomUUID() + '/' + safeName
  const { uri } = await Filesystem.writeFile({
    path,
    data, directory: Directory.Cache, recursive: true,
  })
  return { uri, path }
}

export function shareCancelled(error: unknown) {
  if (!error || typeof error !== 'object') return false
  return ('name' in error && error.name === 'AbortError') ||
    ('message' in error && error.message === 'Share canceled')
}
