import { rgb } from '../color/css'
import type { ColorSource, Frame, TextureLike } from '../line/nodes'
import { COMMON, type Common } from './nodes'

/**
 * One particle, as `addParticle` takes it: Pixi's `Particle` fields, plus
 * which of the container's frames it shows.
 */
export interface ParticleFields {
  x: number
  y: number
  /** In radians, around its anchor. */
  rotation: number
  scaleX: number
  scaleY: number
  /** The point that sits at x, y, from 0 to 1: 0.5, 0.5 is its centre. */
  anchorX: number
  anchorY: number
  /**
   * Multiplied into the texture: any opaque `ColorSource`, kept in the
   * `tint` column as `0xRRGGBB` (its alpha goes in `alpha`: a tint with
   * an alpha of its own throws). White by default.
   */
  tint: ColorSource
  /** 0 to 1. */
  alpha: number
  /** Which of the container's `frames` it shows: the first by default. */
  frame: number
}

/**
 * The particles' fields as columns, one typed array per field: particle
 * `i` is `x[i]`, `y[i]`, … Change them in place whenever you like: the
 * next draw shows the dynamic ones (`dynamicProperties`), and the rest
 * after `updateParticles`. Only the first `count` entries are particles.
 */
export interface ParticleColumns {
  readonly x: Float32Array
  readonly y: Float32Array
  readonly rotation: Float32Array
  readonly scaleX: Float32Array
  readonly scaleY: Float32Array
  readonly anchorX: Float32Array
  readonly anchorY: Float32Array
  readonly tint: Uint32Array
  readonly alpha: Float32Array
  readonly frame: Uint32Array
}

/**
 * Many quads of one texture, kept as columns instead of nodes (Pixi's
 * `ParticleContainer`): no tree, no own transform or children per
 * particle, so tens of thousands can move every frame. Drawn in one call
 * of its own, each quad's corners worked out on the GPU. The container
 * itself is a node: it moves, fades, masks and filters as any other.
 */
export interface Particles extends Common {
  readonly kind: 'particles'
  /** The one texture every particle draws from: a sheet, when `frames` cut it. */
  texture: TextureLike
  /** Parts of the texture particles show, by the index in their `frame` column: the whole texture by default. Whole and upright: a trimmed or turned frame throws when drawn. */
  frames: Frame[]
  /** How many particles fit: the columns' length, fixed when made. */
  readonly capacity: number
  /** How many there are now: the first `count` entries of each column. */
  count: number
  readonly columns: ParticleColumns
  /**
   * Which columns are copied to the GPU on every draw (Pixi's): the rest
   * are copied on the first draw, and again after `updateParticles`, `addParticle`
   * or `removeParticle`. `position` is x, y; `vertex` scaleX, scaleY,
   * anchorX, anchorY; `uvs` frame (and the `frames` list); `color` tint
   * and alpha. Only `position` by default, as Pixi.
   */
  dynamicProperties: ParticleProperties
  /** Goes up whenever the columns that aren't dynamic must be copied again: renderers compare it with what they copied. */
  staticVersion: number
}

/** A switch per group of columns: `true` copies it to the GPU on every draw. */
export interface ParticleProperties {
  position: boolean
  rotation: boolean
  vertex: boolean
  uvs: boolean
  color: boolean
}

/** The columns in each of `dynamicProperties`' groups. */
export const PROPERTY_COLUMNS: Readonly<
  Record<keyof ParticleProperties, readonly (keyof ParticleColumns)[]>
> = {
  position: ['x', 'y'],
  rotation: ['rotation'],
  vertex: ['scaleX', 'scaleY', 'anchorX', 'anchorY'],
  uvs: ['frame'],
  color: ['tint', 'alpha'],
}

/** What a particle is when `addParticle` isn't told otherwise (Pixi's defaults). */
const PARTICLE_DEFAULTS: ParticleFields = {
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  anchorX: 0,
  anchorY: 0,
  tint: 0xffffff,
  alpha: 1,
  frame: 0,
}

/**
 * Room for `capacity` particles of `texture`, none yet, as plain data:
 * the container's own fields (`x`, `alpha`, `filters`…) as any node's.
 * Every particle shows a frame of the texture (all of it by default).
 *
 *   const sparks = particles(spark, { capacity: 10_000, blendMode: 'add' })
 *   const smoke = particles(sheet, { capacity: 500, frames: grid(sheet, { width: 16, height: 16 }) })
 */
export function particles(
  texture: TextureLike,
  options: {
    readonly capacity: number
    readonly frames?: Frame[]
    readonly dynamicProperties?: Partial<ParticleProperties>
  } & Partial<Omit<Particles, OWN | 'dynamicProperties'>>,
): Particles {
  const { capacity, ...fields } = options
  if (!Number.isInteger(capacity) || capacity <= 0)
    throw new RangeError(
      `island: particles' capacity is ${capacity}; it's a whole number above 0, such as 10_000`,
    )
  const frames = fields.frames ?? [[0, 0, texture.width, texture.height]]
  if (frames.length === 0)
    throw new Error('island: particles need at least one frame')
  const columns = columnsFor(capacity)
  const dynamicProperties = { ...DYNAMIC, ...fields.dynamicProperties }
  const made = { ...COMMON(), ...fields, frames, capacity, count: 0, columns }
  const own = { dynamicProperties, staticVersion: 0 }
  return { ...made, ...own, kind: 'particles', texture }
}

/** What `particles` makes itself, never takes. */
type OWN =
  'kind' | 'texture' | 'capacity' | 'count' | 'columns' | 'staticVersion'

/** Pixi's: only the position copied on every draw. */
const DYNAMIC: ParticleProperties = {
  position: true,
  rotation: false,
  vertex: false,
  uvs: false,
  color: false,
}

/** Empty columns for `capacity` particles. */
function columnsFor(capacity: number): ParticleColumns {
  const floats = () => new Float32Array(capacity)
  return {
    ...{ x: floats(), y: floats(), rotation: floats() },
    ...{ scaleX: floats(), scaleY: floats() },
    ...{ anchorX: floats(), anchorY: floats() },
    tint: new Uint32Array(capacity),
    alpha: floats(),
    frame: new Uint32Array(capacity),
  }
}

/**
 * Adds a particle after the others, at `count - 1`; fields left out take
 * Pixi's defaults. Full particles throw: the columns never grow, so a
 * column you hold is never left behind.
 *
 *   addParticle(sparks, { x: 100, y: 50, anchorX: 0.5, anchorY: 0.5, tint: 0xffcc00 })
 *   addParticle(sparks, { x: 120, y: 50, tint: 'gold' })
 */
export function addParticle(
  target: Particles,
  fields: Partial<ParticleFields> = {},
): void {
  if (target.count === target.capacity)
    throw new Error(
      `island: these particles are full (capacity ${target.capacity}); make them with a larger capacity, or remove some first`,
    )
  const at = target.count
  const [r, g, b] = rgb(
    fields.tint ?? PARTICLE_DEFAULTS.tint,
    'island: tint',
    'alpha',
  )
  const byte = (channel: number) => Math.round(channel * 255)
  const tint = (byte(r) << 16) | (byte(g) << 8) | byte(b) // as the column keeps it: 0xRRGGBB
  const particle = { ...PARTICLE_DEFAULTS, ...fields, tint }
  for (const name of FIELDS) target.columns[name][at] = particle[name]
  target.count++
  target.staticVersion++
}

const FIELDS = Object.keys(PARTICLE_DEFAULTS) as (keyof ParticleFields)[]

/**
 * Removes particle `index`: the ones after it move down one, so the order
 * (which is drawn on top) is kept, as Pixi keeps it. That moves every
 * later particle: removing many, walk backwards.
 *
 *   for (let i = sparks.count - 1; i >= 0; i--)
 *     if (sparks.columns.alpha[i]! <= 0) removeParticle(sparks, i)
 */
export function removeParticle(target: Particles, index: number): void {
  if (!Number.isInteger(index) || index < 0 || index >= target.count)
    throw new RangeError(
      `island: there is no particle ${index}; there are ${target.count} (0 to ${target.count - 1})`,
    )
  for (const name of FIELDS)
    target.columns[name].copyWithin(index, index + 1, target.count)
  target.count--
  target.staticVersion++
}

/**
 * Copies the columns that aren't in `dynamicProperties` to the GPU again
 * on the next draw (Pixi's `update()`): after you change them in place.
 *
 *   sparks.columns.tint[3] = 0xff0000
 *   updateParticles(sparks)
 */
export function updateParticles(target: Particles): void {
  target.staticVersion++
}
