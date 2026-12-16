import { rampTo } from './ramp-to'

/** A point or a direction in the listener's space: x right, y up, z towards the listener's back, as Web Audio's. */
export type Vector3 = readonly [x: number, y: number, z: number]

/** How long a move takes when none is given, in ms: about a frame, so a move each frame glides instead of stepping. */
const GLIDE_MS = 20

/**
 * Moves a `PannerNode` (a sound in space) to `[x, y, z]`, gliding there
 * over `duration` ms so it doesn't crackle the way a jump each frame
 * does. Call it each frame with where the thing that sounds is.
 *
 *   const engine = new PannerNode(context, { panningModel: 'HRTF' })
 *   placeAt(engine, [car.x, 0, car.z])
 */
export function placeAt(
  panner: PannerNode,
  [x, y, z]: Vector3,
  options: { readonly duration?: number } = {},
): void {
  const { duration = GLIDE_MS } = options
  const { context, positionX, positionY, positionZ } = panner
  rampTo(context, positionX, x, { duration })
  rampTo(context, positionY, y, { duration })
  rampTo(context, positionZ, z, { duration })
}

export interface PlaceListenerOptions {
  /** Where the listener is. */
  readonly position: Vector3
  /** Where the listener faces: `[0, 0, -1]` when only `up` is given. Left as it is when neither is. */
  readonly forward?: Vector3
  /** Which way is up for the listener: `[0, 1, 0]` when only `forward` is given. */
  readonly up?: Vector3
  /** How long the move takes, in ms: 20 when left out. */
  readonly duration?: number
}

/**
 * Moves `context`'s listener (the ears every panner is heard from), and
 * turns it when `forward` or `up` is given. Firefox gives the listener no
 * params to glide: there it moves at once.
 *
 *   placeListener(context, { position: [hero.x, 0, hero.z], forward: [Math.sin(a), 0, -Math.cos(a)] })
 */
export function placeListener(
  context: BaseAudioContext,
  place: PlaceListenerOptions,
): void {
  const { listener } = context
  const { position, duration = GLIDE_MS } = place
  const turned = place.forward !== undefined || place.up !== undefined
  const forward = place.forward ?? [0, 0, -1]
  const up = place.up ?? [0, 1, 0]
  if (listener.positionX === undefined) {
    listener.setPosition(...position)
    if (turned) listener.setOrientation(...forward, ...up)
    return
  }
  const { positionX, positionY, positionZ } = listener
  const moves: [AudioParam, number][] = [
    [positionX, position[0]],
    [positionY, position[1]],
    [positionZ, position[2]],
  ]
  if (turned) {
    const { forwardX, forwardY, forwardZ, upX, upY, upZ } = listener
    moves.push(
      [forwardX, forward[0]],
      [forwardY, forward[1]],
      [forwardZ, forward[2]],
    )
    moves.push([upX, up[0]], [upY, up[1]], [upZ, up[2]])
  }
  for (const [param, value] of moves)
    rampTo(context, param, value, { duration })
}
