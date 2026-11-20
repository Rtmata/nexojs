import { rgb, straight } from '../color/css'
import type {
  BlendMode,
  ColorSource,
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
  readonly padding?: number
}

/** One pass's shaders and its own inputs, or a list of passes run in order. */
export type FilterShader =
  FilterPass | { readonly passes: readonly FilterPass[] }

/** A filter of your own: its passes and its padding, drawn as they are. */
export interface ShaderFilter extends Filter {
  passes: readonly FilterPass[]
}

/**
 * A filter of your own, as plain data: one fragment shader, or `passes`
 * drawn one after another. The shader is written as Pixi's are: it reads
 * `uTexture` at `vTextureCoord` and writes `finalColor`.
 *
 *   const wave = filter({ fragment: WAVE, uniforms: { uTime: 0 }, padding: 8 })
 *   cabinet.filters = [wave]
 */
export function filter(shader: FilterShader & FilterOptions): ShaderFilter {
  const passes = 'passes' in shader ? shader.passes : [passOf(shader)]
  return { ...filterBase(settings(shader)), make: asGiven, passes }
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
function settings(given: FilterShader & FilterOptions): FilterOptions {
  const {
    fragment: _f,
    vertex: _v,
    samplers: _s,
    passes: _p,
    ...rest
  } = given as FilterPass & { passes?: unknown } & FilterOptions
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
  padding: 0,
})

/**
 * A colour as a shader's `vec3` uniform: red, green and blue, 0 to 1. A
 * colour with an alpha of its own throws, as glass's own filters do: a
 * `vec3` has nowhere to keep it (`vec4Of` does).
 *
 *   filter({ fragment, uniforms: { uColor: vec3Of(0xed427c) } })
 */
export function vec3Of(color: ColorSource): [number, number, number] {
  return rgb(color, 'glass')
}

/** A colour as a shader's `vec4` uniform: red, green, blue and alpha, 0 to 1, straight (not premultiplied). */
export function vec4Of(color: ColorSource): [number, number, number, number] {
  const [r, g, b, a] = straight(color, 'glass')
  return [r, g, b, a]
}
