import type { FilterPlan, TextureLike } from '../line/nodes'
import type { Cable } from './cable'
import { clear } from './clear'
import type { Framebuffer } from './framebuffer'
import { pass, programFor, type Size } from './pass'
import { borrow, giveBack, lentSize, type Pool } from './pool'
import type { BlendMode, Stencil } from './state'
import type { Texture } from './texture'

export interface ApplyFiltersOptions {
  /** Made with `topRowFirst`, as the pool lends them: the passes read it top row first. */
  readonly input: Framebuffer
  /**
   * Where the last pass draws, at `at`, mixed by `blend` over what it
   * holds: a framebuffer, upright in either row order, or the surface when
   * left out.
   */
  readonly target?: Framebuffer
  /** Where the passes in between borrow their framebuffers. */
  readonly pool: Pool
  /** The part of `input` used, from its corner: all of it by default. */
  readonly area?: Size
  /** Real pixels per unit of the sizes the passes get (see `pass`): 1 by default. */
  readonly resolution?: number
  /** Where the area sits in the whole target, for every pass: see `pass`. */
  readonly globalFrame?: readonly [number, number, number, number]
  /**
   * The last pass's: where it draws in `target`, at what resolution,
   * mixed and masked how (see `pass`). The passes before draw at the
   * corner of a borrowed framebuffer, cleared first.
   */
  readonly at?: readonly [number, number]
  readonly targetResolution?: number
  readonly blend?: BlendMode
  readonly stencil?: Stencil
}

/**
 * Every pass of every filter's plan (what each filter's `make` gave), in
 * order, each reading what the last one drew: `input` first, and the
 * last pass straight into `target`, at `at`, as Pixi draws a filter's
 * last pass where the picture ends up. Every pass of a plan also gets
 * what that filter received, as `uFilterInput` when its shader declares
 * it: a bloom adds the node back over its blur, a drop shadow draws it
 * over its shadow; read at the points the pass reads its own input, so
 * an `input` of another size than the framebuffers lent for `area` is
 * first copied into one. With no passes, `input` is copied as it is.
 * When a pass throws (a shader that doesn't compile), what was borrowed
 * is given back before the error goes on.
 *
 *   applyFilters(gpu, plans, { input: scene, target: out, pool: spare })
 */
export function applyFilters(
  gpu: Cable,
  plans: readonly FilterPlan<Texture>[],
  options: ApplyFiltersOptions,
): void {
  if (options.input.texture.rowsBottomUp)
    throw new Error(
      "cable: applyFilters: filters read their input top row first, as Pixi's do; make the input framebuffer with topRowFirst (borrowed ones are)",
    )
  const filters = plans.map(stepsOf).filter((steps) => steps.length > 0)
  const all = filters.length > 0 ? filters : [[COPY]]
  const last = all.at(-1)!.at(-1)!
  const area = options.area ?? options.input.texture
  const { resolution, globalFrame } = options
  const { target, at, targetResolution, blend, stencil } = options
  const straight = { target, at, targetResolution, blend, stencil } // the last pass's: where the picture ends up
  const lentNow = new Set<Framebuffer>() // borrowed and not given back yet: given back if a pass throws
  const lend = () => {
    const lent = borrow(options.pool, area)
    lentNow.add(lent)
    return lent
  }
  const giveBackLent = (lent: Framebuffer) => {
    lentNow.delete(lent)
    giveBack(options.pool, lent)
  }
  try {
    let source = options.input
    for (const steps of all) {
      if (source === options.input && steps.length > 1) {
        // a later pass reads uFilterInput where it reads its own input, a lent framebuffer: an input of another size is copied into one first
        const { width, height } = lentSize(options.pool, area)
        if (
          width !== source.texture.width ||
          height !== source.texture.height
        ) {
          const lent = lend()
          clear(gpu, [0, 0, 0, 0], { target: lent })
          pass(gpu, { ...COPY, input: source.texture, area, target: lent })
          source = lent
        }
      }
      const received = source // kept until the filter's last pass: any of them may read it
      for (const step of steps) {
        const textures = {
          input: source.texture,
          filterInput: received.texture,
        }
        const drawn = { ...step, ...textures, area, resolution, globalFrame }
        const lent = step === last ? null : lend()
        if (lent) {
          clear(gpu, [0, 0, 0, 0], { target: lent })
          pass(gpu, { ...drawn, target: lent })
        } else pass(gpu, { ...drawn, ...straight })
        if (source !== options.input && source !== received)
          giveBackLent(source)
        if (lent) source = lent
      }
      if (received !== options.input) giveBackLent(received)
    }
  } finally {
    for (const lent of lentNow) giveBack(options.pool, lent)
  }
}

/**
 * Compiles now every shader `applyFilters` compiles the first time it
 * draws `plans`: each pass's, the `screened` ones too, and the plain copy
 * it draws when a list has no passes. It draws nothing. A shader is
 * compiled once per context, and compiling stalls the frame it lands in:
 * island's `prepare` calls this on a loading screen instead. It reads
 * only the shaders, so it takes a plan as any filter makes it, whatever
 * its textures: glass's, typed over line's `TextureLike`, as they are.
 *
 *   prepareFilters(gpu, [glow.make(glow), blur.make(blur)])
 */
export function prepareFilters(
  gpu: Cable,
  plans: readonly FilterPlan<TextureLike>[],
): void {
  for (const plan of plans)
    for (const step of [...plan.passes, ...(plan.screened ?? [])])
      programFor(gpu, step)
  programFor(gpu, COPY)
}

type Step = FilterPlan<Texture>['passes'][number]

/** A plan's passes, each with the plan's uniforms under its own. */
function stepsOf(plan: FilterPlan<Texture>): Step[] {
  return plan.passes.map((p) => ({
    ...p,
    uniforms: { ...plan.uniforms, ...p.uniforms },
  }))
}

const COPY: Step = {
  fragment: `in vec2 vTextureCoord;
uniform sampler2D uTexture;
out vec4 finalColor;
void main() { finalColor = texture(uTexture, vTextureCoord); }
`,
}
