import type { Filter, FilterPlan, Placement, TextureLike } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** What a displacement map is: a sprite (or a tiling), placed in the filtered node's space. */
export interface DisplacementMap extends Placement {
  readonly texture: TextureLike
}

/** Pixels moved by a map's red and green, as Pixi's `DisplacementFilter`. */
export interface DisplacementFilter extends Filter {
  /** The map: a sprite placed in the filtered node's own space (as a mask is), not drawn itself. */
  map: DisplacementMap
  /** How far a full channel moves a pixel, `[x, y]` in the filter's pixels: 20 each by default. */
  scale: [number, number]
}

export interface DisplacementOptions extends FilterOptions {
  readonly map: DisplacementMap
  readonly scale?: number | readonly [number, number]
}

/**
 * The node's pixels moved by `map`, as Pixi's `DisplacementFilter`: where
 * the map's red is above half the picture is read from the right, below
 * half from the left; green does the same down and up. Mid grey moves
 * nothing.
 *
 *   const ripple = displacement({ map: sprite(waves), scale: 30 })
 *   pool.filters = [ripple]
 *   ripple.map.x += 1 // the ripples drift
 */
export function displacement(options: DisplacementOptions): DisplacementFilter {
  const { map, scale = 20, ...rest } = options
  const both: [number, number] =
    typeof scale === 'number' ? [scale, scale] : [scale[0], scale[1]]
  return { ...filterBase(rest), map, scale: both, make }
}

/**
 * One pass, as Pixi's: the renderer fills `uFilterMatrix`, from the
 * filter's coordinates to the map's, for this draw. No padding (Pixi's
 * has none): the pixels move within the node's own area.
 */
function make(ripple: DisplacementFilter): FilterPlan {
  const uniforms = { uScale: ripple.scale, uRotation: turnOf(ripple.map) }
  const pass = {
    vertex: DISPLACEMENT_VERTEX,
    fragment: DISPLACEMENT_FRAGMENT,
    uniforms,
    samplers: { uMapTexture: ripple.map.texture },
    spriteMatrices: { uFilterMatrix: ripple.map },
  }
  return { passes: [pass], padding: 0 }
}

/**
 * The map's turn without its size, as Pixi's `uRotation` (its transform's
 * columns at length 1): a turned map pushes the way it is turned.
 * Column by column, as a vec4 (cable sets no `mat2`).
 */
function turnOf({ rotation, scaleX, scaleY }: Placement): number[] {
  const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)]
  const [sx, sy] = [Math.sign(scaleX), Math.sign(scaleY)]
  return [cos * sx, sin * sx, -sin * sy, cos * sy]
}

/** Pixi's displacement vertex: the default one, plus where each corner is on the map. */
const DISPLACEMENT_VERTEX = `in vec2 aPosition;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
uniform mat3 uFilterMatrix;
out vec2 vTextureCoord;
out vec2 vFilterUv;
void main() {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  gl_Position = vec4(position, 0.0, 1.0);
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
  vFilterUv = (uFilterMatrix * vec3(vTextureCoord, 1.0)).xy;
}`

/**
 * Pixi's displacement fragment. The offset is worked out y down, as
 * the scene runs, and turned to the filter's texture, whose rows run
 * bottom up (Pixi's run top down): hence the -1.
 */
const DISPLACEMENT_FRAGMENT = `in vec2 vTextureCoord;
in vec2 vFilterUv;
uniform sampler2D uTexture;
uniform sampler2D uMapTexture;
uniform vec4 uInputClamp;
uniform highp vec4 uInputSize;
uniform vec4 uRotation;
uniform vec2 uScale;
out vec4 finalColor;
void main() {
  vec4 map = texture(uMapTexture, vFilterUv);
  mat2 rotation = mat2(uRotation.xy, uRotation.zw);
  vec2 offset = uInputSize.zw * (rotation * (map.xy - 0.5)) * uScale * vec2(1.0, -1.0);
  finalColor = texture(uTexture, clamp(vTextureCoord + offset, uInputClamp.xy, uInputClamp.zw));
}`
