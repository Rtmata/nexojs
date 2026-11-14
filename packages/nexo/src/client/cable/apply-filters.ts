import type { FilterPlan } from '../line/nodes'
import type { Cable } from './cable'
import { clear } from './clear'
import type { Framebuffer } from './framebuffer'
import { pass, type Size } from './pass'
import { borrow, giveBack, type Pool } from './pool'
import type { Texture } from './texture'

export interface ApplyFiltersOptions {
  readonly input: Framebuffer
  /** Where the last pass draws: a framebuffer at least `area`'s size. */
  readonly target: Framebuffer
  /** Where the passes in between borrow their framebuffers. */
  readonly pool: Pool
  /** The part of `input` used, from its corner: all of it by default. */
  readonly area?: Size
}

/**
 * Every pass of every filter's plan (what each filter's `make` gave), in
 * order, each reading what the last one drew: `input` first, `target`
 * last. With none, `input` is copied as it is.
 *
 *   applyFilters(gpu, plans, { input: scene, target: out, pool: spare })
 */
export function applyFilters(
  gpu: Cable,
  plans: readonly FilterPlan<Texture>[],
  options: ApplyFiltersOptions,
): void {
  const steps = plans.flatMap(stepsOf)
  const all = steps.length > 0 ? steps : [COPY]
  all.reduce((source, step, i) => {
    const out = i === all.length - 1 ? options.target : null
    return run(gpu, step, source, out, options)
  }, options.input)
}

type Step = FilterPlan<Texture>['passes'][number]

/** A plan's passes, each with the plan's uniforms under its own. */
function stepsOf(plan: FilterPlan<Texture>): Step[] {
  return plan.passes.map((p) => ({
    ...p,
    uniforms: { ...plan.uniforms, ...p.uniforms },
  }))
}

/** One pass from `source` into `out` (or a borrowed one); a borrowed `source` goes back. */
function run(
  gpu: Cable,
  step: Step,
  source: Framebuffer,
  out: Framebuffer | null,
  options: ApplyFiltersOptions,
): Framebuffer {
  const area = options.area ?? options.input.texture
  const target = out ?? borrow(options.pool, area)
  clear(gpu, [0, 0, 0, 0], { target })
  pass(gpu, { ...step, input: source.texture, target, area })
  if (source !== options.input) giveBack(options.pool, source)
  return target
}

const COPY: Step = {
  fragment: `in vec2 vTextureCoord;
uniform sampler2D uTexture;
out vec4 finalColor;
void main() { finalColor = texture(uTexture, vTextureCoord); }
`,
}
