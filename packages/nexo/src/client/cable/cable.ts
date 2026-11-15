/** What `cable` draws into: a page's `<canvas>`, or an `OffscreenCanvas` (also in a worker). */
export type Surface = HTMLCanvasElement | OffscreenCanvas

export interface CableOptions {
  /** Ends the context and frees everything made with it. */
  readonly signal: AbortSignal
  /** Smooths the edges of what is drawn straight to the surface; off by default (pixel art stays sharp). */
  readonly antialias?: boolean
}

/**
 * A WebGL2 context and what was made with it, ended by one signal.
 * Plain data: `gl` is the platform's own context, for whatever cable
 * doesn't wrap.
 */
export interface Cable {
  readonly gl: WebGL2RenderingContext
  readonly surface: Surface
  readonly signal: AbortSignal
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
 */
export function cable(surface: Surface, options: CableOptions): Cable {
  const gl = contextOf(surface, options)
  setUp(gl)
  options.signal.addEventListener('abort', () => release(gl), { once: true })
  return { gl, surface, signal: options.signal }
}

function contextOf(
  surface: Surface,
  options: CableOptions,
): WebGL2RenderingContext {
  const antialias = options.antialias ?? false
  const attributes = { antialias, premultipliedAlpha: true, stencil: true } // stencil: masks
  const gl = surface.getContext('webgl2', attributes)
  if (gl) return gl as WebGL2RenderingContext
  if (typeof document === 'undefined')
    throw new Error(
      "cable: this browser gives no WebGL2 context in a worker (some give a worker's OffscreenCanvas only 2D, as WebKit on Linux and Safari 16 do, or the canvas already has another kind); run cable on the page's thread, on the same OffscreenCanvas",
    )
  throw new Error(
    'cable: this browser gives no WebGL2 context here (none, or the canvas already has another kind); the page shows its HTML',
  )
}

/**
 * Whether the surface is antialiased: what its context really got, which
 * is what `antialias` asked for where the GPU can multisample. island's
 * filters that `inherit` follow it.
 *
 *   surfaceAntialias(gpu) // true after cable(canvas, { signal, antialias: true })
 */
export function surfaceAntialias(gpu: Cable): boolean {
  return gpu.gl.getContextAttributes()?.antialias ?? false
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
 * Frees a resource when the context ends, or its own `signal` aborts if
 * given: whichever comes first. Explicit, never a destructor.
 */
export function freeWith(
  gpu: Cable,
  signal: AbortSignal | undefined,
  free: () => void,
): void {
  const life = signal ? AbortSignal.any([gpu.signal, signal]) : gpu.signal
  life.addEventListener('abort', free, { once: true })
}
