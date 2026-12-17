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

/**
 * What every filter has, its settings given or the defaults: for glass's
 * own filters to build on. A setting given as `undefined` takes its
 * default too, as one left out does.
 */
export function filterBase(options: FilterOptions = {}): Omit<Filter, 'make'> {
  const { uniforms = {}, resolution = 'inherit', enabled = true } = options
  const { blendMode = 'inherit', antialias = 'inherit' } = options
  const { clipToViewport = true, backdrop = false, padding = 0 } = options
  return {
    uniforms,
    resolution,
    enabled,
    blendMode,
    antialias,
    clipToViewport,
    backdrop,
    padding,
  }
}

/** A filter of your own draws its passes and padding as they are now. */
function asGiven(filter: ShaderFilter): FilterPlan {
  return { passes: filter.passes, padding: filter.padding }
}

/** A pass alone, without the filter's settings mixed in: in this form, `uniforms` are the filter's. */
function passOf(given: FilterPass): FilterPass {
  const { fragment, vertex, samplers, spriteMatrices, spriteRotations } = given
  return { fragment, vertex, samplers, spriteMatrices, spriteRotations }
}

/** The filter's settings as given: everything but the pass. */
function settings(given: FilterShader & FilterOptions): FilterOptions {
  const {
    fragment: _f,
    vertex: _v,
    samplers: _s,
    spriteMatrices: _m,
    spriteRotations: _r,
    passes: _p,
    ...rest
  } = given as FilterPass & { passes?: unknown } & FilterOptions
  return rest
}

/**
 * A colour as a shader's `vec3` uniform: red, green and blue, 0 to 1. A
 * colour with an alpha of its own throws, as glass's own filters do: a
 * `vec3` has nowhere to keep it (`rgbaOf` does).
 *
 *   filter({ fragment, uniforms: { uColor: rgbOf(0xed427c) } })
 */
export function rgbOf(color: ColorSource): [number, number, number] {
  return rgb(color, 'glass')
}

/** A colour as a shader's `vec4` uniform: red, green, blue and alpha, 0 to 1, straight (not premultiplied). */
export function rgbaOf(color: ColorSource): [number, number, number, number] {
  const [r, g, b, a] = straight(color, 'glass')
  return [r, g, b, a]
}
