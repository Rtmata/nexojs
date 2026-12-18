import { cssString } from '../../shared/glyph/css-string'
import {
  displayProblem,
  faceProblem,
  faceRule,
  type FontDisplayWord,
  type FontFile,
} from '../../shared/glyph/fonts'
import type { Sheet } from '../../shared/glyph/sheet'

/** A file a person brought: a URL (a file on the device) or its bytes. */
export interface LoadableFontFile extends Omit<FontFile, 'src'> {
  readonly src: string | ArrayBuffer | ArrayBufferView
}

/** What `loadFont` takes: `defineFonts`' shape, files from a person. */
export interface LoadableFont {
  readonly family: string
  readonly files: readonly LoadableFontFile[]
  readonly display?: FontDisplayWord
}

/**
 * A font a person imports, in the page while `signal` lives: each
 * file loaded as a `FontFace` and added to `document.fonts`, taken away on
 * abort. In a worker, which has no document, the faces go in the worker's
 * own `self.fonts`, where its `OffscreenCanvas` text finds them.
 *
 * Returns the `@font-face` text, for a document the page's fonts don't
 * reach (an iframe). Bytes go in a `blob:` URL, which a same-origin iframe
 * can read; it is freed on abort too. The person's weight, style and
 * display are checked with `defineFonts`' rules before any of it is
 * written. A file the browser can't load rejects, naming the file and what
 * the browser said; so does an abort.
 *
 *   const mine = await loadFont({ family: 'Mi Fuente', files: [{ src: url }] }, { signal })
 *   frame.srcdoc = `<style>${fonts.css}${mine.css}</style>…`
 */
export async function loadFont(
  font: LoadableFont,
  { signal }: { readonly signal: AbortSignal },
): Promise<Sheet> {
  signal.throwIfAborted()
  const { family, files } = font
  const display = font.display ?? 'swap'

  // A person's values go into CSS as they are: only CSS's own words pass.
  const problem =
    files.map(faceProblem).find(Boolean) ?? displayProblem(font.display)
  if (problem)
    throw new Error(`glyph: loadFont ${JSON.stringify(family)}: ${problem}`)

  // DOM's types describe only the page's global; a worker's holds its fonts.
  const set =
    typeof document === 'undefined'
      ? (self as unknown as { readonly fonts: FontFaceSet }).fonts
      : document.fonts
  const urls = files.map(({ src }) => urlOf(src))
  const faces = files.map(
    (file, i) =>
      new FontFace(family, `url("${cssString(urls[i]!)}")`, {
        ...faceDescriptors(file),
        display,
      }),
  )
  const release = () => {
    for (const face of faces) set.delete(face)
    for (const [i, { src }] of files.entries())
      if (typeof src !== 'string') URL.revokeObjectURL(urls[i]!)
  }

  // Every face loaded, or all freed at the first failure (an error naming its file) or at an abort, even while a file never answers.
  const waited = new AbortController()
  const aborted = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
      signal: waited.signal,
    }),
  )
  const loaded = Promise.all(
    faces.map((face, i) =>
      face.load().catch((cause: unknown) => {
        throw new Error(
          `glyph: loadFont ${JSON.stringify(family)}: ${loadProblem(files[i]!.src, i, cause)}`,
          { cause },
        )
      }),
    ),
  )
  try {
    await Promise.race([loaded, aborted])
  } catch (error) {
    release()
    throw error
  } finally {
    waited.abort()
  }
  if (signal.aborted) {
    release()
    throw signal.reason
  }

  // In the page's (or the worker's) fonts until `signal` aborts.
  for (const face of faces) set.add(face)
  signal.addEventListener('abort', release, { once: true })

  const css = files.map((file, i) => faceRule(family, file, urls[i]!, display))
  return Object.freeze({
    name: `glyph.fonts(loaded ${family})`,
    css: css.join('\n'),
  })
}

/** A file's weight and style as `FontFace` takes them: text, each only when given. */
export function faceDescriptors(
  file: Omit<FontFile, 'src'>,
): FontFaceDescriptors {
  const descriptors: FontFaceDescriptors = {}
  if (file.weight !== undefined) descriptors.weight = String(file.weight)
  if (file.style !== undefined) descriptors.style = file.style
  return descriptors
}

/**
 * Why a file didn't load, as far as can be told: browsers reject a missing
 * file and a file that isn't a font alike, so the message gives what the
 * browser said and what to check for that kind of file.
 */
export function loadProblem(
  src: LoadableFontFile['src'],
  index: number,
  cause: unknown,
): string {
  const said =
    cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)
  if (typeof src !== 'string')
    return `the browser could not load file ${index + 1}, given as bytes (it said ${said}); it must be WOFF2, WOFF, TTF or OTF, and a CSP font-src must allow blob:`
  return `the browser could not load ${JSON.stringify(src)} (it said ${said}); check that the URL answers with the file (no 404, CORS and a CSP font-src allow it) and that it is WOFF2, WOFF, TTF or OTF`
}

/** A URL as given, or a `blob:` URL for bytes. */
function urlOf(src: LoadableFontFile['src']): string {
  return typeof src === 'string'
    ? src
    : URL.createObjectURL(new Blob([src as BlobPart]))
}
