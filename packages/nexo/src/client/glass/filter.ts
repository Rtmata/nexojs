import type {
  BlendMode,
  Filter,
  FilterPass,
  FilterUniform,
} from '../line/nodes'

/** How a filter is set up, all but its shader: every field has a default. */
export interface FilterOptions {
  readonly uniforms?: Record<string, FilterUniform>
  readonly padding?: number
  readonly resolution?: number | 'inherit'
  readonly enabled?: boolean
  readonly blendMode?: BlendMode
  readonly antialias?: boolean
  readonly clipToViewport?: boolean
  readonly backdrop?: boolean
}

/** One pass's shader and its own inputs, or a list of passes run in order. */
export type FilterShader =
  FilterPass | { readonly passes: readonly FilterPass[] }

/**
 * A filter of your own, as plain data: one fragment shader, or `passes`
 * drawn one after another. The shader is written as Pixi's are: it reads
 * `uTexture` at `vTextureCoord` and writes `finalColor`.
 *
 *   const wave = filter({ fragment: WAVE, uniforms: { uTime: 0 }, padding: 8 })
 *   cabinet.filters = [wave]
 */
export function filter(shader: FilterShader & FilterOptions): Filter {
  const passes = 'passes' in shader ? shader.passes : [passOf(shader)]
  return { ...DEFAULTS(), ...settings(shader), passes }
}

/** A pass alone, without the filter's settings mixed in. */
function passOf({ fragment, samplers }: FilterPass): FilterPass {
  return samplers ? { fragment, samplers } : { fragment }
}

/** The filter's settings, uniforms included, as given. */
function settings(given: FilterShader & FilterOptions): Partial<Filter> {
  const {
    fragment: _f,
    samplers: _s,
    passes: _p,
    ...rest
  } = given as FilterPass & { passes?: unknown } & FilterOptions
  return rest
}

const DEFAULTS = (): Omit<Filter, 'passes'> => ({
  uniforms: {},
  padding: 0,
  resolution: 'inherit',
  enabled: true,
  blendMode: 'inherit',
  antialias: false,
  clipToViewport: true,
  backdrop: false,
})
