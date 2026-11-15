import type {
  BlendMode,
  Filter,
  FilterPass,
  FilterPlan,
  FilterUniform,
} from '../line/nodes'

/** How any filter is set up, all but what it draws: every field has a default. */
export interface FilterOptions {
  readonly uniforms?: Record<string, FilterUniform>
  readonly resolution?: number | 'inherit'
  readonly enabled?: boolean
  readonly blendMode?: BlendMode
  readonly antialias?: boolean | 'inherit'
  readonly clipToViewport?: boolean
  readonly backdrop?: boolean
}

/** One pass's shaders and its own inputs, or a list of passes run in order. */
export type FilterShader =
  FilterPass | { readonly passes: readonly FilterPass[] }

/** A filter of your own: its passes and its padding, drawn as they are. */
export interface ShaderFilter extends Filter {
  passes: readonly FilterPass[]
  /** Room around the node for what the filter spreads (a blur, a glow), in scene pixels. */
  padding: number
}

/**
 * A filter of your own, as plain data: one fragment shader, or `passes`
 * drawn one after another. The shader is written as Pixi's are: it reads
 * `uTexture` at `vTextureCoord` and writes `finalColor`.
 *
 *   const wave = filter({ fragment: WAVE, uniforms: { uTime: 0 }, padding: 8 })
 *   cabinet.filters = [wave]
 */
export function filter(
  shader: FilterShader & FilterOptions & { readonly padding?: number },
): ShaderFilter {
  const passes = 'passes' in shader ? shader.passes : [passOf(shader)]
  const { padding = 0, ...rest } = settings(shader)
  return { ...filterBase(rest), make: asGiven, passes, padding }
}

/** What every filter has, its settings given or the defaults: for glass's own filters to build on. */
export function filterBase(options: FilterOptions = {}) {
  return { ...DEFAULTS(), ...options }
}

/** A filter of your own draws its passes and padding as they are now. */
function asGiven(filter: ShaderFilter): FilterPlan {
  return { passes: filter.passes, padding: filter.padding }
}

/** A pass alone, without the filter's settings mixed in. */
function passOf({ fragment, vertex, samplers }: FilterPass): FilterPass {
  const shaders = vertex ? { fragment, vertex } : { fragment }
  return samplers ? { ...shaders, samplers } : shaders
}

/** The filter's settings as given: everything but the shaders. */
function settings(given: FilterShader & FilterOptions & { padding?: number }) {
  const {
    fragment: _f,
    vertex: _v,
    samplers: _s,
    passes: _p,
    ...rest
  } = given as FilterPass & { passes?: unknown } & FilterOptions & {
      padding?: number
    }
  return rest
}

const DEFAULTS = () => ({
  uniforms: {} as Record<string, FilterUniform>,
  resolution: 'inherit' as number | 'inherit',
  enabled: true,
  blendMode: 'inherit' as BlendMode,
  antialias: 'inherit' as boolean | 'inherit',
  clipToViewport: true,
  backdrop: false,
})
