import type { Filter, FilterPass, FilterPlan, Rect } from '../line/nodes'
import { inverse, local, times, type Matrix } from './matrix'
import type { Sprite, Tiling } from './nodes'
import { piecesOf } from './shapes'

/** A width and a height, in real pixels. */
export interface Size {
  readonly width: number
  readonly height: number
}

/**
 * One filtered draw: the area it covers on the target, the size the
 * filters work at (`scale` of it: a filter's `resolution` below the
 * renderer's makes it smaller), and the node's placement.
 */
export interface Job {
  readonly plans: readonly FilterPlan[]
  readonly area: Rect
  readonly scale: number
  readonly size: Size
  readonly world: Matrix
}

/**
 * What each filter draws now: its `make`, with the filter's `uniforms`,
 * padded by the larger of the plan's padding and the filter's own: a
 * padding that isn't 0 or more, from either, throws (a NaN would leave
 * the node undrawn, with no error). A
 * name in the filter's `uniforms` that its plan or one of its passes
 * also sets throws: the plan's value would win, and a change to the
 * filter's would do nothing.
 */
export function plansOf(filters: readonly Filter[]): FilterPlan[] {
  return filters.map((filter, i) => {
    if (!(filter.padding >= 0 && filter.padding < Infinity))
      throw new Error(
        `island: a filter's padding is ${filter.padding} (enabled filter ${i} of the node, from 0); write a number of scene pixels, 0 or more`,
      )
    const made = filter.make(filter)
    if (!(made.padding >= 0 && made.padding < Infinity))
      throw new Error(
        `island: a filter's make gave padding ${made.padding} (enabled filter ${i} of the node, from 0); its make gives a number of scene pixels, 0 or more`,
      )
    for (const name of Object.keys(filter.uniforms)) {
      const by = setterOf(made, name)
      if (by)
        throw new Error(
          `island: ${name} is set both in a filter's uniforms and by its ${by} (enabled filter ${i} of the node, from 0); set it in one place: for a glass filter, change the field it makes ${name} from`,
        )
    }
    const padding = Math.max(made.padding, filter.padding)
    return {
      ...made,
      padding,
      uniforms: { ...filter.uniforms, ...made.uniforms },
    }
  })
}

/** What else in the plan sets the uniform `name`: the plan, a pass (`pass 1`, `screened pass 0`), or nothing (`null`). */
function setterOf(plan: FilterPlan, name: string): string | null {
  if (plan.uniforms && name in plan.uniforms) return 'plan'
  const sets = (pass: FilterPass) =>
    [pass.uniforms, pass.spriteMatrices, pass.spriteRotations].some(
      (set) => set !== undefined && name in set,
    )
  const p = plan.passes.findIndex(sets)
  if (p !== -1) return `pass ${p}`
  const s = (plan.screened ?? []).findIndex(sets)
  return s === -1 ? null : `screened pass ${s}`
}

/**
 * The paddings added up (each may spread further), their whole part in
 * scene pixels, in real pixels: Pixi pads by `(padding | 0) * resolution`.
 */
export function paddingOf(plans: readonly FilterPlan[], resolution: number) {
  const sum = plans.reduce((sum, plan) => sum + plan.padding, 0)
  return Math.trunc(sum) * resolution
}

/** How much smaller the filters work than the renderer draws: the lowest `resolution` asked (none: the renderer's). */
export function filterScaleOf(filters: readonly Filter[], resolution: number) {
  const asked = filters.map((f) =>
    f.resolution === 'inherit' ? resolution : f.resolution,
  )
  return asked.length > 0 ? Math.min(...asked) / resolution : 1
}

/**
 * Whether a node drawn apart (its filters, an advanced blend mode, a soft
 * mask) is drawn antialiased: yes, unless a filter says `false`, or says
 * `inherit` where it is drawn (`where`: the surface, a framebuffer, a
 * parent filter's) isn't antialiased. With no filters, as `where`: its
 * edges as smooth as its neighbours'.
 *
 *   antialiasOf([glow, blur], true) // both inherit: true where it is drawn antialiased
 *   antialiasOf([], true) // only a blend mode or a soft mask: as where it is drawn
 */
export function antialiasOf(filters: readonly Filter[], where: boolean) {
  if (filters.length === 0) return where
  return filters.every((f) => (f.antialias === 'inherit' ? where : f.antialias))
}

/** The area's size at `scale`, in whole pixels. */
export function scaledSize({ width, height }: Rect, scale: number): Size {
  return { width: Math.ceil(width * scale), height: Math.ceil(height * scale) }
}

/** The plans with each pass's `spriteMatrices` filled in as uniforms, for this draw. */
export function resolved(job: Job, lent: Size): FilterPlan[] {
  return job.plans.map((plan) => ({
    ...plan,
    passes: plan.passes.map((pass) => withMatrices(job, lent, pass)),
  }))
}

function withMatrices(job: Job, lent: Size, pass: FilterPass): FilterPass {
  const matrices = filled(pass.spriteMatrices, (sprite) =>
    spriteMatrix(job, lent, sprite),
  )
  const turns = filled(pass.spriteRotations, (sprite) => turnOf(job, sprite))
  if (!matrices && !turns) return pass
  return { ...pass, uniforms: { ...pass.uniforms, ...matrices, ...turns } }
}

/** Each named sprite's uniform, worked out by `fill`; `null` when there are none. */
function filled(
  sprites: Readonly<Record<string, object>> | undefined,
  fill: (sprite: Sprite | Tiling) => number[],
): Record<string, number[]> | null {
  if (!sprites) return null
  const entries = Object.entries(sprites) as [string, Sprite | Tiling][]
  return Object.fromEntries(entries.map(([name, s]) => [name, fill(s)]))
}

/**
 * How `sprite` is turned on the screen: the node's world times its own
 * place, each column at length 1 (sizes out, flips kept), as Pixi's
 * displacement `uRotation`. Column by column.
 */
function turnOf(job: Job, sprite: Sprite | Tiling): number[] {
  const [a, b, c, d] = times(job.world, local(sprite))
  const [x, y] = [Math.hypot(a, b), Math.hypot(c, d)]
  return x && y ? [a / x, b / x, c / y, d / y] : [1, 0, 0, 1]
}

/**
 * From the filter's texture coordinates to `sprite`'s (as Pixi's
 * `calculateSpriteMatrix`): to the lent target's pixels, to the scene's,
 * into the filtered node's space where the sprite is placed (as a
 * mask is), into the sprite, onto its texture. 3 × 3, column by column.
 */
function spriteMatrix(job: Job, lent: Size, sprite: Sprite | Tiling) {
  if (sprite.kind !== 'sprite' && sprite.kind !== 'tiling')
    throw new Error('island: spriteMatrices take a sprite or a tiling')
  const toTarget = targetOf(job, lent)
  const toSprite = times(inverse(local(sprite)), inverse(job.world))
  const [a, b, c, d, tx, ty] = times(
    textureOf(sprite),
    times(toSprite, toTarget),
  )
  return [a, b, 0, c, d, 0, tx, ty, 1]
}

/** Texture coordinates of the lent target to target pixels, y down: the area sits at its top-left, top row first. */
function targetOf(job: Job, lent: Size): Matrix {
  const { area, scale } = job
  const [sx, sy] = [lent.width / scale, lent.height / scale]
  return [sx, 0, 0, sy, area.x, area.y]
}

/**
 * The sprite's own pixels onto its texture's 0 to 1, from where its
 * top-left, top-right and bottom-left corners read it (as Pixi's
 * `TextureMatrix` maps a turned texture): along the top and down the
 * left side, so a turned frame's matrix turns with it.
 */
function textureOf(sprite: Sprite | Tiling): Matrix {
  const { rect, uv } = piecesOf(sprite)[0]!
  const [left, top, right, bottom] = rect
  const [width, height] = [right - left, bottom - top]
  const [a, b] = [(uv[2] - uv[0]) / width, (uv[3] - uv[1]) / width]
  const [c, d] = [(uv[6] - uv[0]) / height, (uv[7] - uv[1]) / height]
  return [a, b, c, d, uv[0] - a * left - c * top, uv[1] - b * left - d * top]
}
