/**
 * Content types by file name, and which of them are text: keep serves
 * files with them, and windmill's build compresses the text ones ahead of
 * time for keep to find.
 */

/** Content types for the file extensions a website usually serves. */
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  map: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json',
  csv: 'text/csv; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  opus: 'audio/opus',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  webm: 'video/webm',
  wasm: 'application/wasm',
  pdf: 'application/pdf',
}

/** The content type for a file name, or a generic binary type if unknown. */
export function contentType(fileName: string): string {
  const name = fileName.slice(fileName.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return 'application/octet-stream' // 'json', '.env': no extension
  const extension = name.slice(dot + 1).toLowerCase()
  return Object.hasOwn(TYPES, extension)
    ? TYPES[extension]!
    : 'application/octet-stream'
}

const TEXT_TYPES = new Set([
  'application/json',
  'application/javascript',
  'application/xml',
])

/**
 * Whether a content type is text, which shrinks well (images, audio, video
 * and fonts come compressed already). A stream of events never is: each
 * event must leave the moment it is written.
 *
 *   compressible('image/svg+xml') // true
 */
export function compressible(type: string | null): boolean {
  const essence = type?.split(';')[0]?.trim().toLowerCase() ?? ''
  if (essence === 'text/event-stream') return false
  return (
    essence.startsWith('text/') ||
    TEXT_TYPES.has(essence) ||
    essence.endsWith('+json') ||
    essence.endsWith('+xml')
  )
}
