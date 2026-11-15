import { readAtlas } from './atlas'
import { readBitmapFont, type BitmapFont } from './bitmap-font'
import type { Frame } from './nodes'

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
}

/** An atlas: its image, its frames by name, and its animations' frames by name. */
export interface Atlas {
  readonly image: ImageBitmap
  readonly frames: Record<string, Frame>
  readonly animations: Record<string, Frame[]>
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
 * An image, decoded with its alpha premultiplied (as cable draws), into
 * an `ImageBitmap`. Works in a worker.
 *
 *   const sheet = await loadImage('/img/hero.png', { signal })
 */
export function loadImage(
  url: string,
  options: LoadOptions,
): Promise<ImageBitmap> {
  return load(`image ${url}`, options, (signal) =>
    bitmapOf(url, signal, options.cache),
  )
}

/**
 * A TexturePacker JSON atlas and its image: `{ image, frames, animations }`.
 *
 *   const atlas = await loadAtlas('/img/hero.json', { signal })
 *   sprite(texture(gpu, atlas.image), { frame: atlas.frames.walk_0 })
 */
export function loadAtlas(url: string, options: LoadOptions): Promise<Atlas> {
  return load(`atlas ${url}`, options, (signal) =>
    atlasOf(url, signal, options.cache),
  )
}

/**
 * An AngelCode BMFont `.fnt` file (text or XML) and its picture, as a
 * font island's `bitmapText` draws: a pixel font, or a single-channel
 * signed-distance one. Its `signal` is the one the loading lived by: the
 * cache's, or yours without a cache. Works in a worker.
 *
 *   const arcade = await loadBitmapFont('/fonts/arcade.fnt', { signal, cache })
 *   const score = bitmapText(arcade, 'HI 12000', { x: 8, y: 8 })
 */
export function loadBitmapFont(
  url: string,
  options: LoadOptions,
): Promise<BitmapFont> {
  return load(`bitmap font ${url}`, options, (signal) =>
    bitmapFontOf(url, signal, options.cache),
  )
}

/**
 * A `<video>` ready to play its first frame: muted and inline, so it may
 * play without a gesture. In the page only, never in a worker.
 *
 *   const clip = await loadVideo('/video/intro.mp4', { signal })
 */
export function loadVideo(
  url: string,
  options: LoadOptions,
): Promise<HTMLVideoElement> {
  if (typeof document === 'undefined')
    throw new Error(
      `line: loadVideo needs a page; ${url} can't be a video in a worker`,
    )
  return load(`video ${url}`, options, (signal) => videoOf(url, signal))
}

/** Through the cache when there is one: then the loading lives by the cache's signal. */
function load<T>(
  key: string,
  options: LoadOptions,
  make: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const { cache, signal } = options
  if (!cache) return make(signal)
  if (!cache.entries.has(key)) cache.entries.set(key, make(cache.signal))
  return untilAborted(cache.entries.get(key) as Promise<T>, signal)
}

/** The shared result, or this caller's abort first: the loading goes on for the others. */
function untilAborted<T>(shared: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason)
  const aborted = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
    }),
  )
  return Promise.race([shared, aborted])
}

async function fetched(url: string, signal: AbortSignal): Promise<Response> {
  const response = await fetch(url, { signal }).catch((error: Error) => {
    if (signal.aborted) throw signal.reason
    throw new Error(`line: ${url} couldn't load: ${error.message}`)
  })
  if (!response.ok) throw new Error(`line: ${url} answered ${response.status}`)
  return response
}

/** WebGL leaves an ImageBitmap's alpha as it is, so it's premultiplied here. */
async function bitmapOf(
  url: string,
  signal: AbortSignal,
  cache?: Assets,
): Promise<ImageBitmap> {
  const blob = await (await fetched(url, signal)).blob()
  const bitmap = await createImageBitmap(blob, {
    premultiplyAlpha: 'premultiply',
  }).catch(() => {
    throw new Error(`line: ${url} is not an image the browser can decode`)
  })
  cache?.bitmaps.add(bitmap)
  return bitmap
}

async function atlasOf(
  url: string,
  signal: AbortSignal,
  cache?: Assets,
): Promise<Atlas> {
  const response = await fetched(url, signal)
  const sheet = readAtlas(await response.json(), response.url) // absolute: the image resolves against it
  const image = await bitmapOf(sheet.image, signal, cache)
  return { image, frames: sheet.frames, animations: sheet.animations }
}

async function bitmapFontOf(
  url: string,
  signal: AbortSignal,
  cache?: Assets,
): Promise<BitmapFont> {
  const response = await fetched(url, signal)
  const { image, ...font } = readBitmapFont(await response.text(), response.url) // absolute: the picture resolves against it
  const atlas = await bitmapOf(image, signal, cache)
  return { ...font, atlas, signal }
}

function videoOf(url: string, signal: AbortSignal): Promise<HTMLVideoElement> {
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
    const failed = () =>
      reject(new Error(`line: ${url} couldn't play as a video`))
    const gaveUp = () => (stop(video), reject(signal.reason))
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
