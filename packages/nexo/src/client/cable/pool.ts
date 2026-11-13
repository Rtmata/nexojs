import type { Cable } from './cable'
import { framebuffer, type Framebuffer } from './framebuffer'

/** Framebuffers lent out and given back, so a filter doesn't make new ones every frame. */
export interface Pool {
  readonly gpu: Cable
  readonly signal: AbortSignal
  /** The ones given back, by size. */
  readonly free: Map<string, Framebuffer[]>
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
  return { gpu, signal: options.signal, free: new Map() }
}

/**
 * A framebuffer of exactly this size: one given back, or a new one. What
 * it holds is whatever was drawn last: clear it.
 *
 *   const pass = borrow(spare, { width: 320, height: 240 })
 */
export function borrow(
  from: Pool,
  size: { readonly width: number; readonly height: number },
): Framebuffer {
  const given = from.free.get(keyOf(size))?.pop()
  return given ?? framebuffer(from.gpu, size, { signal: from.signal })
}

/** Gives `target` back for the next `borrow` of its size. */
export function giveBack(to: Pool, target: Framebuffer): void {
  const key = keyOf(target.texture)
  to.free.set(key, [...(to.free.get(key) ?? []), target])
}

const keyOf = (size: { readonly width: number; readonly height: number }) =>
  `${size.width}×${size.height}`
