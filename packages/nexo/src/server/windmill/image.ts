import { createHash } from 'node:crypto'
import { basename, extname } from 'node:path'
import type { ImageFiles } from '../../shared/http/types'
import { imagePlaceholder, imageSize, webpAt } from '../dock/bun'
import { HASHED_FOLDER } from '../http/built-files'

/** What `image()` takes: the widths to make, and the request's context. */
export interface ImageOptions {
  /** The widths to make, in pixels: `[480, 960, 1600]`. One wider than the picture gives the picture's own width. */
  widths: readonly number[]
  /** The page's context, which says where the picture's file is and, in a build, takes what is made (`ctx.images`). */
  ctx: { readonly images?: ImageFiles }
}

/**
 * A picture as a page shows it, the data omino's `<Img>` takes: `src`, the
 * variants for `srcset` (narrowest first), the size the picture shows at,
 * and a blurred placeholder to show until it loads. Read-only: in a build
 * every page that asks for the same picture gets this same object.
 */
export interface ImageData {
  readonly src: string
  readonly srcset: readonly { readonly url: string; readonly width: number }[]
  readonly width: number
  readonly height: number
  /** A `data:` URL; `null` without a build. */
  readonly placeholder: string | null
}

/**
 * A picture of a static folder ready for `<Img>`. While the build renders
 * the page it makes a WebP at each width (never wider than the picture),
 * named by a hash of its bytes under `/_built/images/`, which the build
 * writes and browsers keep a year, plus a ThumbHash placeholder. Without a build (in
 * development, or a page the production server renders) it gives the file
 * as it is: its own URL and its size, no variants, no placeholder.
 *
 *   load: async (ctx) => image('/photos/hero.jpg', { widths: [480, 960, 1600], ctx })
 *   // in the page: <Img {...hero} sizes="100vw" alt="The museum's hall" />
 */
export function image(path: string, options: ImageOptions): Promise<ImageData> {
  const files = options.ctx.images
  if (!files?.ship) return pictureOf(path, options)
  const made = madeIn.get(files) ?? new Map<string, Promise<ImageData>>()
  madeIn.set(files, made)
  const key = `${path} ${options.widths.join(' ')}`
  let picture = made.get(key)
  if (!picture) {
    picture = pictureOf(path, options)
    made.set(key, picture)
  }
  return picture
}

/**
 * What each build has made, by its `images`: a picture the layout or many
 * pages show is encoded once, not once per page. It goes with the build.
 */
const madeIn = new WeakMap<ImageFiles, Map<string, Promise<ImageData>>>()

/** The picture made: the work `image()` does once per build. */
async function pictureOf(
  path: string,
  options: ImageOptions,
): Promise<ImageData> {
  const { widths, ctx } = options
  if (
    widths.length === 0 ||
    !widths.every((width) => Number.isInteger(width) && width > 0)
  )
    throw new Error(
      `windmill: image: ${path}: widths are whole numbers of pixels above 0, like [480, 960, 1600]`,
    )
  const files = ctx.images
  if (!files)
    throw new Error(
      `windmill: image: ${path}: this context has no images; pass the ctx keep or the build gives the page`,
    )
  const file = await files.fileOf(path)
  if (file === null)
    throw new Error(
      `windmill: image: ${path} is in no static folder; give the URL path of a file in one ('/photos/hero.jpg' for public/photos/hero.jpg)`,
    )
  const size = await imageSize(file)
  if (!files.ship) return { src: path, srcset: [], ...size, placeholder: null }

  // each width once, none wider than the picture, narrowest first
  const made = [...new Set(widths.map((w) => Math.min(w, size.width)))].sort(
    (a, b) => a - b,
  )
  const stem = basename(path, extname(path)).replace(/[^\w-]+/g, '-') // a space would split srcset
  const variants = await Promise.all(made.map((w) => webpAt(file, w)))
  const srcset = variants.map((variant) => {
    const hash = createHash('sha256')
      .update(variant.bytes)
      .digest('hex')
      .slice(0, 8)
    const url = `${HASHED_FOLDER}images/${stem}-${variant.width}-${hash}.webp`
    files.ship!(url, variant.bytes)
    return { url, width: variant.width }
  })
  const largest = variants.at(-1)!
  return {
    src: srcset.at(-1)!.url,
    srcset,
    width: largest.width,
    height: largest.height,
    placeholder: await imagePlaceholder(file),
  }
}
