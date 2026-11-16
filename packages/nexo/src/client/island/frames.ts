import type { TextureLike } from './backend'
import type { Frame, Sprite } from './nodes'

/**
 * A sheet cut into equal frames, left to right, then top to bottom; a
 * partial cell at the edge is left out.
 *
 *   const walk = grid(sheet, { width: 16, height: 16 })
 */
export function grid(
  texture: TextureLike,
  cell: { readonly width: number; readonly height: number },
): Frame[] {
  const columns = Math.floor(texture.width / cell.width)
  const rows = Math.floor(texture.height / cell.height)
  const at = (i: number) => [i % columns, Math.floor(i / columns)] as const
  return Array.from({ length: columns * rows }, (_, i) => {
    const [column, row] = at(i)
    return [column * cell.width, row * cell.height, cell.width, cell.height]
  })
}

/** An animation as plain data: which sprite, which frames, how fast, and how far along. */
export interface Animation {
  readonly sprite: Sprite
  readonly frames: readonly Frame[]
  /** Frames per second. */
  fps: number
  /** Starts again at the end; else it stays on the last frame (on the first before its start). */
  loop: boolean
  /** Ms since it started; negative before it, wrapping round a looping one. */
  time: number
}

/**
 * An animation of `sprite` through `frames`. Nothing runs by itself: call
 * `advance` in your ticker.
 *
 *   const walking = animation(hero, walk.slice(0, 4), { fps: 8, loop: true })
 */
export function animation(
  sprite: Sprite,
  frames: readonly Frame[],
  options: { readonly fps: number; readonly loop?: boolean },
): Animation {
  if (frames.length === 0)
    throw new Error('island: an animation needs at least one frame')
  const made = {
    sprite,
    frames,
    fps: options.fps,
    loop: options.loop ?? true,
    time: 0,
  }
  return (show(made), made)
}

/**
 * Moves the animation on by `dt` ms and shows the frame that falls there.
 *
 *   ticker(({ dt }) => { advance(walking, dt); draw(view, stage) }, { signal })
 */
export function advance(target: Animation, dt: number): void {
  target.time += dt
  show(target)
}

/**
 * Shows the frame its time falls on. Before the start (a negative time,
 * played backwards past it) a looping one wraps round from its end, and
 * one that stops stays on its first frame, as it stays on its last.
 */
function show(target: Animation): void {
  const step = Math.floor((target.time * target.fps) / 1000)
  const count = target.frames.length
  const at = target.loop
    ? ((step % count) + count) % count
    : Math.min(Math.max(step, 0), count - 1)
  target.sprite.frame = target.frames[at]!
}
