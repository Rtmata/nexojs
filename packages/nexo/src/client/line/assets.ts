import { readAtlas } from './atlas'
import { readBitmapFont, type BitmapFont } from './bitmap-font'
import type { Frame } from './nodes'
import { fetched, throughCache, type Fetching } from '../loading/load'

/**
 * A cache of what was loaded, as a value: the same URL gives the same
 * result, loaded once. Aborting its signal forgets everything and closes
 * every image it holds.
 */
export interface Assets {
  readonly signal: AbortSignal
  readonly entries: Map<string, Promise<unknown>>
  readonly bitmaps: Set<ImageBitmap>
}

export interface LoadOptions {
  /** Stops this caller's waiting; without a cache, the loading too. */
  readonly signal: AbortSignal
  /** Where to keep and find what was loaded: the loading then lives by the cache's signal. */
  readonly cache?: Assets
  /**
   * `fetch`'s own: `'low'` for what loads in the background, so what the
   * page waits for goes first. The browser's choice when left out. Taken
   * from the first caller, who starts the loading.
   */
  readonly priority?: RequestPriority
}

/** An atlas: its image, its frames by name, its animations' frames by name, each frame's ms when the file gives them, and its resolution. */
export interface Atlas {
  readonly image: ImageBitmap
  readonly frames: Record<string, Frame>
  readonly animations: Record<string, Frame[]>
  readonly durations: Record<string, number>
  /** Its image's pixels per scene pixel, its `meta.scale` (0.5 for AssetPack's `@0.5x`): give it to the texture. */
  readonly resolution: number
}

/**
 * An animated image's frames laid out in one picture, rows of them left
 * to right, and how long each one shows: `frames[i]` lasts `durations[i]`
 * ms. A sprite and an animation take them as an atlas's.
 */
export interface AnimatedImage {
  readonly image: ImageBitmap
  readonly frames: Frame[]
  readonly durations: number[]
}

/**
 * A cache of loaded images, atlases, bitmap fonts and videos, until `signal` aborts.
 *
 *   const cache = assets({ signal })
 *   const hero = await loadImage('/img/hero.png', { signal, cache })
 */
export function assets(options: { readonly signal: AbortSignal }): Assets {
  const made = {
    signal: options.signal,
    entries: new Map(),
    bitmaps: new Set<ImageBitmap>(),
  }
  options.signal.addEventListener('abort', () => forget(made), { once: true })
  return made
}

function forget(cache: Assets): void {
  for (const bitmap of cache.bitmaps) bitmap.close()
  cache.bitmaps.clear()
  cache.entries.clear()
}

/**
 * The size of the bitmap `loadImage` gives, as Pixi's `loadSvg` takes it:
 * `width × resolution` by `height × resolution` pixels, rounded up.
 */
export interface ImageSize {
  /** In CSS pixels: the image's own by default; with only `height`, its own width scaled the same, keeping its shape. */
  readonly width?: number
  /** In CSS pixels: the image's own by default; with only `width`, its own height scaled the same, keeping its shape. */
  readonly height?: number
  /** Real pixels per CSS pixel: 1 by default; 2 or `devicePixelRatio` for an SVG drawn larger, so it stays sharp. */
  readonly resolution?: number
}

/**
 * An image, decoded with its alpha premultiplied (as cable draws), into
 * an `ImageBitmap`. An SVG (served as `image/svg+xml`) is drawn into
 * pixels by the page at `width` × `height` × `resolution`, so it stays
 * sharp at the size it will be shown (an `<svg>` with no width and
 * height is 300 × 150, as browsers size one); a picture of pixels is
 * resized to that size. Works in a worker, except an SVG: a worker has no `Image`
 * to draw one with.
 *
 *   const sheet = await loadImage('/img/hero.png', { signal })
 *   const logo = await loadImage('/img/logo.svg', { signal, resolution: 2 })
 *   sprite(cable.texture(gpu, logo, { resolution: 2 })) // drawn at its own size, sharp on a density of 2
 */
export async function loadImage(
  url: string,
  options: LoadOptions & ImageSize,
): Promise<ImageBitmap> {
  const { width, height, resolution } = options
  const size = { width, height, resolution }
  for (const [name, value] of Object.entries(size))
    if (value !== undefined && !(Number.isFinite(value) && value > 0))
      throw new Error(
        `line: loadImage's ${name} is ${value}; it's a number above 0, or left out for the image's own`,
      )
  const sized = Object.values(size).some((value) => value !== undefined)
  const key = sized
    ? `image ${url} ${width} ${height} ${resolution}`
    : `image ${url}` // another size is another bitmap
  return throughCache(key, options, (fetching) =>
    bitmapOf(url, fetching, options.cache, size),
  )
}

/**
 * An animated GIF, WebP or PNG, decoded by the browser's `ImageDecoder`
 * (the type is the one the server answers with): every frame, whole as
 * the browser shows it, laid out in one picture with its alpha
 * premultiplied, and each frame's ms. A frame of 10 ms or less shows for
 * 100, as browsers show it. Works in a worker. `ImageDecoder` is only in
 * a secure context (https or localhost), and in Safari from 27.3.
 *
 *   const chew = await loadAnimatedImage('/img/chew.gif', { signal })
 *   const face = sprite(cable.texture(gpu, chew.image), { frame: chew.frames[0] })
 *   const chewing = animation(face, chew.frames, { durations: chew.durations })
 */
export function loadAnimatedImage(
  url: string,
  options: LoadOptions,
): Promise<AnimatedImage> {
  return throughCache(`animated image ${url}`, options, (fetching) =>
    animatedOf(url, fetching, options.cache),
  )
}

/**
 * A TexturePacker JSON atlas and its image: `{ image, frames, animations,
 * durations, resolution }`; `durations` has each frame's ms when the
 * file gives them (Aseprite's `duration`), `resolution` is its
 * `meta.scale` (1 when left out). Given to the texture, a sheet packed
 * at half size draws as its full-size twin.
 *
 *   const atlas = await loadAtlas('/img/hero.json', { signal })
 *   const sheet = texture(gpu, atlas.image, { resolution: atlas.resolution })
 *   sprite(sheet, { frame: atlas.frames.walk_0 })
 */
export function loadAtlas(url: string, options: LoadOptions): Promise<Atlas> {
  return throughCache(`atlas ${url}`, options, (fetching) =>
    atlasOf(url, fetching, options.cache),
  )
}

/**
 * An AngelCode BMFont `.fnt` file (text or XML) and its picture, as a
 * font island's `bitmapText` draws: a pixel font, or a single-channel
 * signed-distance one. Its `signal` is the one the loading lived by: the
 * cache's, or yours without a cache; when it aborts, the picture is
 * closed. Works in a worker.
 *
 *   const arcade = await loadBitmapFont('/fonts/arcade.fnt', { signal, cache })
 *   const score = bitmapText(arcade, 'HI 12000', { x: 8, y: 8 })
 */
export function loadBitmapFont(
  url: string,
  options: LoadOptions,
): Promise<BitmapFont> {
  return throughCache(`bitmap font ${url}`, options, (fetching) =>
    bitmapFontOf(url, fetching, options.cache),
  )
}

/**
 * A `<video>` ready to play its first frame: muted and inline, so it may
 * play without a gesture. In the page only, never in a worker.
 *
 *   const clip = await loadVideo('/video/intro.mp4', { signal })
 */
export async function loadVideo(
  url: string,
  options: LoadOptions,
): Promise<HTMLVideoElement> {
  if (typeof document === 'undefined')
    throw new Error(
      `line: loadVideo needs a page; ${url} can't be a video in a worker`,
    )
  // a <video> fetches by itself: no priority
  return throughCache(`video ${url}`, options, ({ signal }) =>
    videoOf(url, signal),
  )
}

/** What each of a bundle's loadings is given: the bundle's `signal`, `cache` and `priority`. */
export interface BundleLoadOptions {
  readonly signal: AbortSignal
  readonly cache: Assets
  /** `fetch`'s own, for every loading: `'low'` for a bundle loaded in the background. */
  readonly priority?: RequestPriority
}

/** A bundle's loadings by name: each a function that loads one thing with the options it is given. */
export type BundleManifest = Record<
  string,
  (options: BundleLoadOptions) => Promise<unknown>
>

/** What a bundle gives: each name's loaded value, typed as its loading gives it. */
export type Bundle<M extends BundleManifest> = {
  readonly [K in keyof M]: Awaited<ReturnType<M[K]>>
}

/**
 * Everything a manifest names, loaded together through one cache, as an
 * object with the same names. `onProgress` gets the fraction done (0 to 1)
 * as each one finishes. The first that fails rejects the bundle; the
 * others go on loading into the cache. Load in the background by not
 * awaiting it, with `priority: 'low'` so what the page waits for goes
 * first; unload by aborting the cache's signal.
 *
 *   const level = assets({ signal: levelSignal })
 *   const { tiles, hero } = await loadBundle(
 *     {
 *       tiles: (o) => loadImage('/l1/tiles.png', o),
 *       hero: (o) => loadAtlas('/l1/hero.json', o),
 *     },
 *     { signal, cache: level, onProgress: (done) => (bar.value = done) },
 *   )
 */
export async function loadBundle<M extends BundleManifest>(
  manifest: M,
  options: BundleLoadOptions & {
    readonly onProgress?: (fraction: number) => void
  },
): Promise<Bundle<M>> {
  const { signal, cache, priority, onProgress } = options
  const given = priority ? { signal, cache, priority } : { signal, cache }
  const names = Object.keys(manifest)
  let done = 0
  const loaded = await Promise.all(
    names.map(async (name) => {
      const value = await manifest[name]!(given)
      done++
      onProgress?.(done / names.length)
      return [name, value] as const
    }),
  )
  return Object.fromEntries(loaded) as Bundle<M>
}

/**
 * WebGL leaves an ImageBitmap's alpha as it is, so it's premultiplied
 * here. `createImageBitmap` takes no SVG, so an SVG is drawn by an
 * `Image` onto a canvas of the size asked, and the bitmap made from that.
 */
async function bitmapOf(
  url: string,
  fetching: Fetching,
  cache?: Assets,
  size: ImageSize = {},
): Promise<ImageBitmap> {
  const blob = await (await fetched('line', url, fetching)).blob()
  const premultiplyAlpha = 'premultiply'
  let bitmap: ImageBitmap
  if (blob.type.startsWith('image/svg+xml')) {
    if (typeof Image === 'undefined')
      throw new Error(
        `line: ${url} is an SVG, and a worker has no Image to draw one into pixels; load it with loadImage on the page and post the bitmap, or draw its paths as shapes with island's svgPath`,
      )
    const image = new Image()
    const source = URL.createObjectURL(blob)
    image.src = source
    await image.decode().then(
      () => URL.revokeObjectURL(source),
      (error) => {
        URL.revokeObjectURL(source)
        throw new Error(`line: ${url} is an SVG the browser can't draw`, {
          cause: error,
        })
      },
    )
    const own = { width: image.naturalWidth, height: image.naturalHeight } // 300 × 150 when its <svg> has no width and height, in every browser
    const { width, height, resolution: r = 1 } = sizeFor(own, size)
    const canvas = new OffscreenCanvas(
      Math.ceil(width * r),
      Math.ceil(height * r),
    )
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high' // a fractional resolution resamples the edge pixels: as smoothly as it can
    context.drawImage(image, 0, 0, width * r, height * r) // the exact size, so the rounding up trims nothing
    bitmap = await createImageBitmap(canvas, { premultiplyAlpha })
  } else {
    bitmap = await createImageBitmap(blob, { premultiplyAlpha }).catch(
      (error) => {
        throw new Error(`line: ${url} is not an image the browser can decode`, {
          cause: error,
        })
      },
    )
    if (Object.values(size).some((value) => value !== undefined)) {
      // a picture of pixels has no more detail to give: resized, smoothly
      const { width, height, resolution: r = 1 } = sizeFor(bitmap, size)
      const decoded = bitmap
      try {
        bitmap = await createImageBitmap(decoded, {
          premultiplyAlpha,
          resizeWidth: Math.ceil(width * r),
          resizeHeight: Math.ceil(height * r),
          resizeQuality: 'high',
        })
      } finally {
        decoded.close()
      }
    }
  }
  if (fetching.signal.aborted) {
    // given up on while it was decoded
    bitmap.close()
    throw fetching.signal.reason
  }
  cache?.bitmaps.add(bitmap)
  return bitmap
}

/** The size asked, each side the image's own when left out, or scaled as the other side when only that one is given. */
export function sizeFor(
  own: { readonly width: number; readonly height: number },
  asked: ImageSize,
): { width: number; height: number; resolution?: number } {
  const { width, height, resolution } = asked
  if (width !== undefined && height !== undefined)
    return { width, height, resolution }
  if (width !== undefined)
    return { width, height: (own.height * width) / own.width, resolution }
  if (height !== undefined)
    return { width: (own.width * height) / own.height, height, resolution }
  return { width: own.width, height: own.height, resolution }
}

async function animatedOf(
  url: string,
  fetching: Fetching,
  cache?: Assets,
): Promise<AnimatedImage> {
  const { signal } = fetching
  if (typeof ImageDecoder === 'undefined')
    throw new Error(
      `line: loadAnimatedImage needs the browser's ImageDecoder, which a page has only in a secure context (https or localhost), and Safari from 27.3; ${url} can't be read here`,
    )
  const response = await fetched('line', url, fetching)
  const type = (response.headers.get('content-type') ?? '')
    .split(';')[0]!
    .trim()
  // Firefox and WebKit throw, rather than say false, for a type that isn't an image
  const readable = await ImageDecoder.isTypeSupported(type).catch(() => false)
  if (!type || !readable)
    throw new Error(
      `line: ${url} is ${type || 'of no type'}, not an image this browser's ImageDecoder reads (an animated GIF, WebP or PNG)`,
    )
  const decoder = new ImageDecoder({ data: response.body!, type })
  const giveUp = () => decoder.close() // its pending decodes reject; the reason thrown is the signal's
  signal.addEventListener('abort', giveUp, { once: true })
  const frames: Frame[] = []
  const durations: number[] = []
  let bitmap: ImageBitmap
  try {
    await decoder.tracks.ready
    await decoder.completed
    const count = decoder.tracks.selectedTrack!.frameCount
    // Every frame, whole, into one picture, as near a square as rows allow,
    // each in a cell with its edge extruded around it.
    const columns = Math.ceil(Math.sqrt(count))
    const rows = Math.ceil(count / columns)
    let context: OffscreenCanvasRenderingContext2D | null = null
    for (let i = 0; i < count; i++) {
      const { image } = await decoder.decode({ frameIndex: i })
      const [width, height] = [image.displayWidth, image.displayHeight]
      const cellWidth = width + 2 * EXTRUDE_PX
      const cellHeight = height + 2 * EXTRUDE_PX
      // sized by the first frame: every frame of an animated image has the same size
      context ??= new OffscreenCanvas(
        cellWidth * columns,
        cellHeight * rows,
      ).getContext('2d')!
      const x = (i % columns) * cellWidth + EXTRUDE_PX
      const y = Math.floor(i / columns) * cellHeight + EXTRUDE_PX
      context.drawImage(image, x, y)
      extrude(context, image, x, y)
      frames.push([x, y, width, height])
      const ms = (image.duration ?? 0) / 1000 // microseconds, or none
      durations.push(ms > 10 ? ms : 100) // as browsers show a GIF's 0 and 10 ms
      image.close()
    }
    bitmap = await createImageBitmap(context!.canvas, {
      premultiplyAlpha: 'premultiply',
    })
  } catch (error) {
    if (signal.aborted) throw signal.reason
    throw new Error(
      `line: ${url} couldn't be decoded as ${type}: ${(error as Error).message}`,
      { cause: error },
    )
  } finally {
    signal.removeEventListener('abort', giveUp)
    decoder.close()
  }
  if (signal.aborted) {
    // given up on while it was laid out
    bitmap.close()
    throw signal.reason
  }
  cache?.bitmaps.add(bitmap)
  return { image: bitmap, frames, durations }
}

/**
 * How far each frame's edge is copied around it in the picture an animated
 * image is laid out in, in pixels: TexturePacker's extrude.
 */
const EXTRUDE_PX = 1

/**
 * TexturePacker's extrude: the frame drawn at `x`, `y` gets its edge pixels
 * copied around it, so a frame drawn half a pixel off reads its own edge
 * beside it, not the next frame's, as a picture of its own does.
 */
function extrude(
  context: OffscreenCanvasRenderingContext2D,
  image: VideoFrame,
  x: number,
  y: number,
): void {
  const [width, height] = [image.displayWidth, image.displayHeight]
  const [right, bottom] = [width - 1, height - 1]
  const border = EXTRUDE_PX
  // the four sides: the edge column or row, stretched across the border
  context.drawImage(image, 0, 0, 1, height, x - border, y, border, height)
  context.drawImage(image, right, 0, 1, height, x + width, y, border, height)
  context.drawImage(image, 0, 0, width, 1, x, y - border, width, border)
  context.drawImage(image, 0, bottom, width, 1, x, y + height, width, border)
  // the four corners: each corner's pixel
  const corners = [
    [0, 0, x - border, y - border],
    [right, 0, x + width, y - border],
    [0, bottom, x - border, y + height],
    [right, bottom, x + width, y + height],
  ] as const
  for (const [sx, sy, tx, ty] of corners)
    context.drawImage(image, sx, sy, 1, 1, tx, ty, border, border)
}

async function atlasOf(
  url: string,
  fetching: Fetching,
  cache?: Assets,
): Promise<Atlas> {
  const response = await fetched('line', url, fetching)
  const json = await response.json().catch((error) => {
    throw new Error(`line: ${url} is not JSON`, { cause: error })
  })
  const sheet = readAtlas(json, response.url) // absolute: the image resolves against it
  const image = await bitmapOf(sheet.image, fetching, cache)
  const { frames, animations, durations, resolution } = sheet
  return { image, frames, animations, durations, resolution }
}

async function bitmapFontOf(
  url: string,
  fetching: Fetching,
  cache?: Assets,
): Promise<BitmapFont> {
  const { signal } = fetching
  const response = await fetched('line', url, fetching)
  const { image, ...font } = readBitmapFont(await response.text(), response.url) // absolute: the picture resolves against it
  const atlas = await bitmapOf(image, fetching, cache)
  // the font ends with its signal: the cache closes its picture; without one, it is closed here
  if (!cache)
    signal.addEventListener('abort', () => atlas.close(), { once: true })
  return { ...font, atlas, signal }
}

function videoOf(url: string, signal: AbortSignal): Promise<HTMLVideoElement> {
  // an abort that came before would never fire its event again
  if (signal.aborted) return Promise.reject(signal.reason)
  const video = Object.assign(document.createElement('video'), {
    muted: true,
    playsInline: true,
  })
  video.crossOrigin = 'anonymous' // a video from another origin that allows it can still become a texture
  const ready = readyOf(video, url, signal)
  video.src = url
  return ready
}

/** The first frame is there; or it can't play; or the caller gave up. */
function readyOf(video: HTMLVideoElement, url: string, signal: AbortSignal) {
  return new Promise<HTMLVideoElement>((resolve, reject) => {
    const once = { once: true }
    const failed = () => {
      const { error } = video
      const why = error?.message ? `: ${error.message}` : ''
      stop(video)
      reject(
        new Error(`line: ${url} couldn't play as a video${why}`, {
          cause: error,
        }),
      )
    }
    const gaveUp = () => {
      stop(video)
      reject(signal.reason)
    }
    video.addEventListener('loadeddata', () => resolve(video), once)
    video.addEventListener('error', failed, once)
    signal.addEventListener('abort', gaveUp, once)
  })
}

/** Stops the loading: no source, and load() drops what was coming. */
function stop(video: HTMLVideoElement): void {
  video.removeAttribute('src')
  video.load()
}
