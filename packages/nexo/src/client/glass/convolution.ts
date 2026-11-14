import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** Each pixel worked out from its 3 × 3 neighbours, as pixi-filters' `ConvolutionFilter`. */
export interface ConvolutionFilter extends Filter {
  /**
   * 9 weights, row by row from the top-left neighbour: the pixel is the
   * neighbours times them, added up (its alpha stays). All 0 by default,
   * as in Pixi: set one, such as `[0, -1, 0, -1, 5, -1, 0, -1, 0]` to sharpen.
   */
  matrix: number[]
  /** The width a neighbour is away from, as a step of 1 / `width` across the texture: 200 by default. */
  width: number
  /** The height a neighbour is away from, as a step of 1 / `height` down the texture: 200 by default. */
  height: number
}

export interface ConvolutionOptions extends FilterOptions {
  readonly matrix?: readonly number[]
  readonly width?: number
  readonly height?: number
}

/**
 * The node through a 3 × 3 convolution, as pixi-filters'
 * `ConvolutionFilter` (its defaults, its shader): blur, sharpen, emboss
 * or find edges, by the matrix.
 *
 *   const edges = convolution({ matrix: [0, 1, 0, 1, -4, 1, 0, 1, 0] })
 *   photo.filters = [edges]
 *   edges.matrix = [0, 0, 0, 0, 1, 0, 0, 0, 0] // the photo as it was, next draw
 */
export function convolution(
  options: ConvolutionOptions = {},
): ConvolutionFilter {
  const { matrix = ZEROS, width = 200, height = 200, ...settings } = options
  const fields = { matrix: [...matrix], width, height }
  return { ...filterBase(settings), ...fields, make }
}

const ZEROS: readonly number[] = Array(9).fill(0)

/** One pass, no padding, as Pixi's: the step to a neighbour is `1 / width` and `1 / height`, as its setters store it. */
function make(edges: ConvolutionFilter): FilterPlan {
  const uniforms = {
    uMatrix: edges.matrix,
    uTexelSize: [1 / edges.width, 1 / edges.height],
  }
  return { passes: [{ fragment: CONVOLUTION, uniforms }], padding: 0 }
}

/**
 * pixi-filters' convolution fragment. Its top row is a step up the
 * picture; the filter's texture rows run bottom up (Pixi's run top
 * down), so a step up is `+y` here, hence the -1 on `texel.y`.
 */
const CONVOLUTION = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec2 uTexelSize;
uniform mat3 uMatrix;
void main(void) {
  vec2 texel = uTexelSize * vec2(1.0, -1.0);
  vec4 c11 = texture(uTexture, vTextureCoord - texel);
  vec4 c12 = texture(uTexture, vec2(vTextureCoord.x, vTextureCoord.y - texel.y));
  vec4 c13 = texture(uTexture, vec2(vTextureCoord.x + texel.x, vTextureCoord.y - texel.y));
  vec4 c21 = texture(uTexture, vec2(vTextureCoord.x - texel.x, vTextureCoord.y));
  vec4 c22 = texture(uTexture, vTextureCoord);
  vec4 c23 = texture(uTexture, vec2(vTextureCoord.x + texel.x, vTextureCoord.y));
  vec4 c31 = texture(uTexture, vec2(vTextureCoord.x - texel.x, vTextureCoord.y + texel.y));
  vec4 c32 = texture(uTexture, vec2(vTextureCoord.x, vTextureCoord.y + texel.y));
  vec4 c33 = texture(uTexture, vTextureCoord + texel);
  finalColor =
    c11 * uMatrix[0][0] + c12 * uMatrix[0][1] + c13 * uMatrix[0][2] +
    c21 * uMatrix[1][0] + c22 * uMatrix[1][1] + c23 * uMatrix[1][2] +
    c31 * uMatrix[2][0] + c32 * uMatrix[2][1] + c33 * uMatrix[2][2];
  finalColor.a = c22.a;
}`
