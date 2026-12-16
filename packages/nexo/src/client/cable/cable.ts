import type { Buffer } from './buffer'
import type { Program } from './program'
import type { Texture, TextureSource } from './texture'

/** What `cable` draws into: a page's `<canvas>`, or an `OffscreenCanvas` (also in a worker). */
export type Surface = HTMLCanvasElement | OffscreenCanvas

export interface CableOptions {
  /** Ends the context and frees everything made with it. */
  readonly signal: AbortSignal
  /** Smooths the edges of what is drawn straight to the surface; off by default (pixel art stays sharp). */
  readonly antialias?: boolean
  /**
   * Called when the browser takes the GPU away (a driver reset, too many
   * contexts, a phone putting the tab to sleep). Until it is back, every
   * cable call draws nothing, and none throws.
   */
  readonly onContextLost?: () => void
  /**
   * Called when the GPU is back. cable remakes what it made on its next
   * use, from what it kept; what was only drawn into a framebuffer is
   * gone, so remake here what you drew yourself (a `generateTexture`).
   */
  readonly onContextRestored?: () => void
}

/**
 * A WebGL2 context and what was made with it, ended by one signal.
 * Plain data: `gl` is the platform's own context, for whatever cable
 * doesn't wrap. Everything cable keeps for that context is one field,
 * `kept`, so two contexts share nothing and all of it goes with the gpu.
 */
export interface Cable {
  readonly gl: WebGL2RenderingContext
  readonly surface: Surface
  readonly signal: AbortSignal
  readonly kept: Kept
}

/** Everything cable keeps for one context, beside the context itself. */
export interface Kept {
  /** One program and one white pixel for every recording on the context, not one each: made on its first `recording`; `null` before. */
  recordingParts: { readonly program: Program; readonly white: Texture } | null
  /** The same for every smooth recording and smooth batch (`recordSmooth`, `smoothBatch`), its own program reading its own vertices: made on its first; `null` before. */
  smoothRecordingParts: {
    readonly program: Program
    readonly white: Texture
  } | null
  /** The same for those made with `dashes`: the program that also works dashes out. */
  dashedSmoothRecordingParts: {
    readonly program: Program
    readonly white: Texture
  } | null
  /** How many times the context came back after a loss: 0 until the first (`contextRestoresOf`). */
  contextRestores: number
  /** Every resource made with it that is not freed yet, by the object you hold: how to make it again after a loss, and at which restore it last was. */
  readonly remakes: WeakMap<
    object,
    { made: number; readonly remake: () => void }
  >
  /** Programs that didn't compile when made again after a loss, and why: every draw with one says so again (`current`). */
  readonly brokenPrograms: WeakMap<object, Error>
  /** The programs passes draw with, by their shaders: each compiled on its first pass. */
  readonly passPrograms: Map<string, Program>
  /** The square passes draw, two triangles from 0 to 1, made on the first pass; `null` before. */
  passQuad: Buffer | null
  /** What each texture shows when `upload` gave it new pixels since it was made: what it is uploaded from again after a loss. */
  readonly textureSources: WeakMap<Texture, TextureSource>
}

/**
 * The GPU, through WebGL2, on `surface` until `signal` aborts. Colours are
 * premultiplied by their alpha everywhere (textures are uploaded so, and
 * blending adds `source + destination × (1 − source alpha)`), so
 * transparent edges never show a dark fringe. Without WebGL2 it throws,
 * saying so: the page's HTML is what stays.
 *
 *   const gpu = cable(canvas, { signal })
 *
 * In a worker, on a canvas the page hands over. cable, line's `loadImage`
 * and `ticker` (the worker's own frames), island's scenes, text included,
 * and glass's filters all run there; line's `loadVideo` needs the page,
 * and events stay on it. The page measures the canvas with `fitCanvas`
 * and posts its size and density; the worker's `followSize` applies them:
 *
 *   // page.ts
 *   const canvas = document.querySelector('canvas')!
 *   const offscreen = canvas.transferControlToOffscreen()
 *   const worker = new Worker(new URL('./scene.ts', import.meta.url), { type: 'module' })
 *   worker.postMessage({ canvas: offscreen }, [offscreen])
 *   fitCanvas(canvas, { signal, worker })
 *
 *   // scene.ts, the worker
 *   import * as cable from '@nexoamigos/nexo/cable'
 *   self.onmessage = ({ data }) => {
 *     if (!data.canvas) return // fitCanvas's own messages, read by followSize
 *     const { signal } = new AbortController()
 *     const gpu = cable.cable(data.canvas, { signal })
 *     const view = renderer(gpu, { signal, backend: cable })
 *     cable.followSize(gpu, self, { signal, renderer: view })
 *     const stage = group()
 *     ticker(() => draw(view, stage), { signal })
 *   }
 *
 * An engine whose workers have no WebGL2 (WebKit on Linux, Safari 16)
 * throws saying so; the same code then runs on the page's thread.
 * A first ask the browser refuses is asked again at once (Chromium's
 * GPU process may still be settling); refused twice, it throws with the
 * browser's own reason when it gave one.
 *
 * A context the browser takes away (a driver reset, too many contexts)
 * is asked back: until it comes, cable draws nothing and nothing throws;
 * then everything made with it is made again on its next use, from what
 * it kept, but what was drawn into a framebuffer, which comes back empty.
 *
 * Given a signal that had already aborted, it throws, saying so, before
 * asking the surface for a context: that abort would never fire again.
 */
export function cable(surface: Surface, options: CableOptions): Cable {
  const { signal } = options
  // an abort that already happened never fires again, so a context made now would never be released: refuse before making one, and the canvas stays free for a later cable
  if (signal.aborted)
    throw new Error(
      'cable: its signal had already aborted, so nothing would ever release the context; start it with a signal that is still running',
      { cause: signal.reason },
    )
  const gl = contextOf(surface, options)
  setUp(gl)
  const kept: Kept = {
    recordingParts: null,
    smoothRecordingParts: null,
    dashedSmoothRecordingParts: null,
    contextRestores: 0,
    remakes: new WeakMap(),
    brokenPrograms: new WeakMap(),
    passPrograms: new Map(),
    passQuad: null,
    textureSources: new WeakMap(),
  }
  const gpu: Cable = { gl, surface, signal, kept }
  {
    // a lost context comes back only if the loss is cancelled; what was made is remade on its next use (`current`)
    const lost = (event: Event) => {
      event.preventDefault()
      options.onContextLost?.()
    }
    const restored = () => {
      gpu.kept.contextRestores++
      setUp(gl) // a restored context starts from WebGL's defaults
      options.onContextRestored?.()
    }
    surface.addEventListener('webglcontextlost', lost, { signal })
    surface.addEventListener('webglcontextrestored', restored, { signal })
  }
  signal.addEventListener('abort', () => release(gl), { once: true })
  return gpu
}

function contextOf(
  surface: Surface,
  options: CableOptions,
): WebGL2RenderingContext {
  const antialias = options.antialias ?? false
  const attributes = { antialias, premultipliedAlpha: true, stencil: true } // stencil: masks
  let reason = '' // the browser's own, when it fires one (Chromium does, during getContext)
  const heard = (event: Event) => {
    reason = (event as WebGLContextEvent).statusMessage
  }
  surface.addEventListener('webglcontextcreationerror', heard)
  // asked again at once: Chromium reports a transient failure while its GPU process is still settling, and the second ask gets a context
  const gl = (surface.getContext('webgl2', attributes) ??
    surface.getContext('webgl2', attributes)) as WebGL2RenderingContext | null
  surface.removeEventListener('webglcontextcreationerror', heard)
  // an earlier cable on this canvas lost its context on purpose when it ended, and the canvas gives that one again: it never comes back
  if (gl?.isContextLost())
    throw new Error(
      "cable: this canvas's context was ended by an earlier cable; draw on a new canvas",
    )
  if (gl) return gl
  if (reason)
    throw new Error(
      `cable: no WebGL2 context here (${reason}); asked twice, the browser gave none, so the page shows its HTML`,
    )
  if (typeof document === 'undefined')
    throw new Error(
      "cable: this browser gives no WebGL2 context in a worker (some give a worker's OffscreenCanvas only 2D, as WebKit on Linux and Safari 16 do, or the canvas already has another kind); run cable on the page's thread, on the same OffscreenCanvas",
    )
  throw new Error(
    'cable: this browser gives no WebGL2 context here (none, or the canvas already has another kind); the page shows its HTML',
  )
}

/** Premultiplied alpha, as the docs above say. */
function setUp(gl: WebGL2RenderingContext): void {
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
}

/** Frees the context at once, instead of waiting for the garbage collector. */
function release(gl: WebGL2RenderingContext): void {
  gl.getExtension('WEBGL_lose_context')?.loseContext()
}

/**
 * How many times the context came back after a loss: 0 until the first.
 * What is drawn only into a framebuffer is gone after each, so a cache of
 * drawings (island's `cacheAsTexture`) keeps the count it was drawn at,
 * and draws again when it changes.
 *
 *   const key = `${node.cacheVersion} ${contextRestoresOf(gpu)}`
 */
export function contextRestoresOf(gpu: Cable): number {
  return gpu.kept.contextRestores
}

/**
 * Keeps `resource` (its GL objects just made) for a lost context:
 * `remake` makes them again, from what the resource keeps, on its first
 * use after the context comes back (`current`). `free` deletes them when
 * the context ends or `signal` aborts; nothing remakes them after. Stale
 * ones are not deleted: they went with the lost context, and the new one
 * refuses them with a warning. A signal that had already aborted would
 * never fire: they are deleted at once, and it throws, as line's loaders
 * do with what they made for a signal that aborted.
 */
export function keep(
  gpu: Cable,
  resource: object,
  parts: {
    readonly remake: () => void
    readonly free: () => void
    readonly signal: AbortSignal | undefined
  },
): void {
  const life = parts.signal
    ? AbortSignal.any([gpu.signal, parts.signal])
    : gpu.signal // whichever ends first: explicit, never a destructor
  if (life.aborted) {
    parts.free()
    throw new Error(
      "cable: this was made with a signal that had already aborted (its own, or its gpu's), so nothing would ever free it; make it with a signal that is still running",
      { cause: life.reason },
    )
  }
  gpu.kept.remakes.set(resource, {
    made: gpu.kept.contextRestores,
    remake: parts.remake,
  })
  const free = () => {
    const gone = stale(gpu, resource) // asked before it is forgotten
    gpu.kept.remakes.delete(resource)
    if (!gone) parts.free()
  }
  life.addEventListener('abort', free, { once: true })
}

/** Whether `resource`'s GL objects are from before the context last came back: its next use remakes them. */
export function stale(gpu: Cable, resource: object): boolean {
  const entry = gpu.kept.remakes.get(resource)
  return entry !== undefined && entry.made !== gpu.kept.contextRestores
}

/**
 * Makes `resource`'s GL objects again if they are stale. Marked made
 * first: a remake that throws (a closed `ImageBitmap` to upload) throws
 * once, not on every frame; but a program whose shaders didn't compile
 * again throws that on every call, as it has nothing to draw with. Every
 * draw asks this of what it uses, so a resource freed by its signal
 * (forgotten by `keep`) throws here, saying so: bound anyway, it would
 * draw nothing, or the wrong thing, silently.
 */
export function current(gpu: Cable, resource: object): void {
  const entry = gpu.kept.remakes.get(resource)
  if (entry === undefined)
    throw new Error(
      'cable: this was freed when its signal aborted, and something still draws with it; take the nodes that use it out of the scene, or make it again (load the texture again)',
    )
  if (entry.made !== gpu.kept.contextRestores) {
    entry.made = gpu.kept.contextRestores
    entry.remake()
  }
  const broken = gpu.kept.brokenPrograms.get(resource)
  if (broken) throw broken
}
