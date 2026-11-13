import type { Cable } from './cable'
import { clear } from './clear'
import type { Framebuffer } from './framebuffer'
import { pass } from './pass'
import { borrow, giveBack, type Pool } from './pool'
import type { UniformValue } from './render'
import type { Texture } from './texture'

/** One pass of a filter, as `applyFilters` reads it. */
export interface FilterPassSource {
  readonly fragment: string
  readonly uniforms?: Readonly<Record<string, UniformValue>>
  readonly samplers?: Readonly<Record<string, Texture>>
}

/** A filter as `applyFilters` reads it: its passes, uniforms for all of them, and whether it's on. */
export interface FilterSource {
  readonly passes: readonly FilterPassSource[]
  readonly uniforms?: Readonly<Record<string, UniformValue>>
  readonly enabled?: boolean
}

export interface ApplyOptions {
  readonly input: Framebuffer
  /** Where the last pass draws: a framebuffer the size of `input`. */
  readonly target: Framebuffer
  /** Where the passes in between borrow their framebuffers. */
  readonly pool: Pool
}

/**
 * Every pass of every enabled filter, in order, each reading what the
 * last one drew: `input` first, `target` last. With none, `input` is
 * copied as it is.
 *
 *   applyFilters(gpu, [blur, crt], { input: scene, target: out, pool: spare })
 */
export function applyFilters(
  gpu: Cable,
  filters: readonly FilterSource[],
  options: ApplyOptions,
): void {
  const steps = filters.filter((f) => f.enabled !== false).flatMap(stepsOf)
  const all = steps.length > 0 ? steps : [COPY]
  all.reduce((source, step, i) => {
    const out = i === all.length - 1 ? options.target : null
    return run(gpu, step, source, out, options)
  }, options.input)
}

/** A filter's passes, each with the filter's uniforms under its own. */
function stepsOf(filter: FilterSource): FilterPassSource[] {
  return filter.passes.map((p) => ({
    ...p,
    uniforms: { ...filter.uniforms, ...p.uniforms },
  }))
}

/** One pass from `source` into `out` (or a borrowed one); a borrowed `source` goes back. */
function run(
  gpu: Cable,
  step: FilterPassSource,
  source: Framebuffer,
  out: Framebuffer | null,
  options: ApplyOptions,
): Framebuffer {
  const target = out ?? borrow(options.pool, source.texture)
  clear(gpu, [0, 0, 0, 0], { target })
  pass(gpu, { ...step, input: source.texture, target })
  if (source !== options.input) giveBack(options.pool, source)
  return target
}

const COPY: FilterPassSource = {
  fragment: `in vec2 vTextureCoord;
uniform sampler2D uTexture;
out vec4 finalColor;
void main() { finalColor = texture(uTexture, vTextureCoord); }
`,
}
