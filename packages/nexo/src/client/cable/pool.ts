import type { Cable } from './cable'
import { framebuffer, type Framebuffer } from './framebuffer'
import type { Size } from './pass'

/** Framebuffers lent out and given back, so a filter doesn't make new ones every frame. */
export interface Pool {
  readonly gpu: Cable
  readonly signal: AbortSignal
  /** The ones given back, by size and whether antialiased. */
  readonly free: Map<string, Framebuffer[]>
  /** What frees each one alone, when the surface changes size. */
  readonly lives: WeakMap<Framebuffer, AbortController>
  /** The surface's size when the free ones were made. */
  surface: string
}

/**
 * A pool of framebuffers on `gpu`, all freed when `signal` aborts.
 *
 *   const spare = pool(gpu, { signal })
 */
export function pool(
  gpu: Cable,
  options: { readonly signal: AbortSignal },
): Pool {
  const free = new Map<string, Framebuffer[]>()
  return {
    gpu,
    signal: options.signal,
    free,
    lives: new WeakMap(),
    surface: '',
  }
}

/**
 * A framebuffer at least this size, as Pixi lends them: each side the
 * next power of two, or the surface's when that is smaller and enough.
 * So few sizes are ever made. Its top row is first (`topRowFirst`), as
 * the passes of a filter read and draw, as Pixi's do: what is drawn into
 * it from its top-left is upright. What is in it is whatever was drawn last:
 * clear it. When the surface changes size, the ones waiting are freed.
 * `antialias` lends an antialiased one (`resolveSamples` it before reading),
 * kept apart from the others.
 *
 *   const pass = borrow(spare, { width: 300, height: 200 }) // 512 × 256
 */
export function borrow(
  from: Pool,
  size: Size,
  options: { readonly antialias?: boolean } = {},
): Framebuffer {
  forgetIfResized(from)
  const fitted = fittedSize(size, from.gpu.surface)
  const antialias = options.antialias ?? false
  const waiting = from.free.get(keyOf(fitted, antialias))?.pop()
  return waiting ?? made(from, fitted, antialias)
}

/** Gives `target` back for the next `borrow` that fits it. */
export function giveBack(to: Pool, target: Framebuffer): void {
  const key = keyOf(target.texture, target.multisampled !== null)
  to.free.set(key, [...(to.free.get(key) ?? []), target])
}

function made(from: Pool, size: Size, antialias: boolean): Framebuffer {
  const life = new AbortController()
  const signal = AbortSignal.any([from.signal, life.signal])
  const target = framebuffer(from.gpu, size, {
    antialias,
    signal,
    topRowFirst: true,
  })
  from.lives.set(target, life)
  return target
}

/** The surface changed size: the framebuffers waiting were fitted to the old one. */
function forgetIfResized(from: Pool): void {
  const { width, height } = from.gpu.surface
  const surface = `${width}×${height}`
  if (surface === from.surface) return
  for (const waiting of from.free.values())
    for (const target of waiting) from.lives.get(target)?.abort()
  from.free.clear()
  from.surface = surface
}

function fittedSize(size: Size, surface: Size): Size {
  return {
    width: fitted(size.width, surface.width),
    height: fitted(size.height, surface.height),
  }
}

/** The next power of two, or the surface's side when that is smaller and enough. */
function fitted(side: number, surface: number): number {
  const power = 2 ** Math.ceil(Math.log2(Math.max(1, side)))
  return side <= surface ? Math.min(power, surface) : power
}

const keyOf = (size: Size, antialias: boolean) =>
  `${size.width}×${size.height}${antialias ? ' antialiased' : ''}`
