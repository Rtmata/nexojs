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
  /** Frames per second, every frame alike; `null` when `durations` say how long each one lasts. */
  fps: number | null
  /** Ms each frame lasts, one for each frame, as a GIF's; `null` when `fps` paces them. */
  readonly durations: readonly number[] | null
  /** Starts again at the end; else it stays on the last frame (on the first before its start). */
  loop: boolean
  /** Ms since it started; negative before it, wrapping round a looping one. */
  time: number
}

/**
 * An animation of `sprite` through `frames`, every frame alike at `fps`,
 * or each for its own ms in `durations` (a GIF's, an Aseprite sheet's).
 * Nothing runs by itself: call `advance` in your ticker.
 *
 *   const walking = animation(hero, walk.slice(0, 4), { fps: 8, loop: true })
 *   const blinking = animation(eye, blink, { durations: [2000, 80, 120] })
 */
export function animation(
  sprite: Sprite,
  frames: readonly Frame[],
  options:
    | {
        readonly fps: number
        readonly durations?: never
        readonly loop?: boolean
      }
    | {
        readonly durations: readonly number[]
        readonly fps?: never
        readonly loop?: boolean
      },
): Animation {
  if (frames.length === 0)
    throw new Error('island: an animation needs at least one frame')
  const { fps = null, durations = null } = options
  {
    // fps or durations, one duration for each frame, each a time that passes
    if (fps !== null && durations !== null)
      throw new Error('island: an animation takes fps or durations, not both')
    if (fps === null && durations === null)
      throw new Error(
        'island: an animation needs fps (frames a second) or durations (ms for each frame)',
      )
    if (durations && durations.length !== frames.length)
      throw new Error(
        `island: an animation has ${frames.length} frames and ${durations.length} durations; give one duration (ms) for each frame`,
      )
    for (const ms of durations ?? [])
      if (!(ms > 0 && Number.isFinite(ms)))
        throw new Error(
          `island: a frame's duration is ms more than 0; got ${ms}`,
        )
    if (fps !== null && !(fps > 0 && Number.isFinite(fps)))
      throw new Error(
        `island: an animation's fps is frames a second, more than 0; got ${fps}`,
      )
  }
  const made = {
    sprite,
    frames,
    fps,
    durations,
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
export function advance(animation: Animation, dt: number): void {
  animation.time += dt
  show(animation)
}

/**
 * Shows the frame its time falls on. Before the start (a negative time,
 * played backwards past it) a looping one wraps round from its end, and
 * one that stops stays on its first frame, as it stays on its last.
 */
function show(animation: Animation): void {
  const { frames, durations, loop, time } = animation
  const count = frames.length
  if (!durations) {
    // every frame alike: the step its time falls on. 1000 / fps isn't exact,
    // so a time meant to land on a step's start can come a hair short of it
    // (k * 1000 / 60 * 60 / 1000 < k): within a billionth of a step counts as on it
    const step = Math.floor((time * animation.fps!) / 1000 + 1e-9)
    const at = loop
      ? ((step % count) + count) % count
      : Math.min(Math.max(step, 0), count - 1)
    animation.sprite.frame = frames[at]!
    return
  }
  if (animation.fps !== null)
    throw new Error(
      'island: this animation is paced by its durations; fps set on it would change nothing (make a new animation with fps)',
    )
  {
    // each frame its own ms: walk the run until the time falls in one
    let total = 0
    for (const ms of durations) total += ms
    if (!loop && time >= total)
      return void (animation.sprite.frame = frames[count - 1]!)
    let left = loop ? time % total : Math.max(time, 0)
    if (left < 0) left += total // before the start, a looping one wraps round from its end
    let at = 0
    while (at < count - 1 && left >= durations[at]!) left -= durations[at++]! // the last takes what rounding leaves
    animation.sprite.frame = frames[at]!
  }
}
