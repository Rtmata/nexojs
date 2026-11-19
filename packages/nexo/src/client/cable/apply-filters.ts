import type { FilterPlan } from '../line/nodes'
import type { Cable } from './cable'
import { clear } from './clear'
import type { Framebuffer } from './framebuffer'
import { pass, programFor, type Size } from './pass'
import { borrow, giveBack, type Pool } from './pool'
import type { Texture } from './texture'

export interface ApplyFiltersOptions {
  /** Made with `topRowFirst`, as the pool lends them: the passes read it top row first. */
  readonly input: Framebuffer
  /** Where the last pass draws: a framebuffer at least `area`'s size, the area at its top-left, upright in either row order. */
  readonly target: Framebuffer
  /** Where the passes in between borrow their framebuffers. */
  readonly pool: Pool
  /** The part of `input` used, from its corner: all of it by default. */
  readonly area?: Size
  /** Real pixels per unit of the sizes the passes get (see `pass`): 1 by default. */
  readonly resolution?: number
  /** Where the area sits in the whole target, for every pass: see `pass`. */
  readonly globalFrame?: readonly [number, number, number, number]
}

/**
 * Every pass of every filter's plan (what each filter's `make` gave), in
 * order, each reading what the last one drew: `input` first, `target`
 * last. Every pass of a plan also gets what that filter received, as
 * `uFilterInput` when its shader declares it: a bloom adds the node back
 * over its blur, a drop shadow draws it over its shadow. With no passes,
 * `input` is copied as it is.
 *
 *   applyFilters(gpu, plans, { input: scene, target: out, pool: spare })
 */
export function applyFilters(
  gpu: Cable,
  plans: readonly FilterPlan<Texture>[],
  options: ApplyFiltersOptions,
): void {
  if (!options.input.topRowFirst)
    throw new Error(
      "cable: applyFilters: filters read their input top row first, as Pixi's do; make the input framebuffer with topRowFirst (borrowed ones are)",
    )
  const filters = plans.map(stepsOf).filter((steps) => steps.length > 0)
  const all = filters.length > 0 ? filters : [[COPY]]
  const last = all.at(-1)!.at(-1)!
  const area = options.area ?? options.input.texture
  let source = options.input
  for (const steps of all) {
    const received = source // kept until the filter's last pass: any of them may read it
    for (const step of steps) {
      const target = step === last ? options.target : borrow(options.pool, area)
      clear(gpu, [0, 0, 0, 0], { target })
      const textures = { input: source.texture, filterInput: received.texture }
      const { resolution, globalFrame } = options
      pass(gpu, { ...step, ...textures, target, area, resolution, globalFrame })
      if (source !== options.input && source !== received)
        giveBack(options.pool, source)
      source = target
    }
    if (received !== options.input) giveBack(options.pool, received)
  }
}

/**
 * Compiles now every shader `applyFilters` compiles the first time it
 * draws `plans`: each pass's, the `screened` ones too, and the plain copy
 * it draws when a list has no passes. It draws nothing. A shader is
 * compiled once per context, and compiling stalls the frame it lands in:
 * island's `prepare` calls this on a loading screen instead.
 *
 *   prepareFilters(gpu, [glow.make(glow), blur.make(blur)])
 */
export function prepareFilters(
  gpu: Cable,
  plans: readonly FilterPlan<Texture>[],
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
