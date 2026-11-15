import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** Fast approximate antialiasing, as PixiJS v7's `FXAAFilter`: nothing to set but a filter's own settings. */
export type FxaaFilter = Filter

export type FxaaOptions = FilterOptions

/**
 * The node's hard edges smoothed, as PixiJS v7's `FXAAFilter` (its
 * shaders, from @pixi/filter-fxaa 7.4.2, after Armin Ronacher's
 * webgl-meincraft): each pixel looks at its four diagonal neighbours'
 * brightness and blends along the edge it finds. Best on the whole
 * screen, last.
 *
 *   stage.filters = [fxaa()]
 */
export function fxaa(options: FxaaOptions = {}): FxaaFilter {
  return { ...filterBase(options), make }
}

/** One pass; no padding, as Pixi's. */
function make(): FilterPlan {
  return { passes: [{ vertex: FXAA_VERTEX, fragment: FXAA }], padding: 0 }
}

/**
 * Pixi v7's FXAA vertex, in WebGL 2's words and v8's names
 * (`uInputSize`, `uOutputFrame`, `uOutputTexture` for v7's `inputSize`,
 * `outputFrame` and projection): the neighbours' coordinates worked out
 * once per corner, not per pixel. The diagonals are read either way up
 * alike, so the bottom-up rows need no flip. Its neighbours are the
 * texture's own pixels, so it counts in real pixels (`uInputPixel`), not
 * in scene pixels as Pixi's: at a resolution of 2 it still reads the
 * texel next door.
 */
const FXAA_VERTEX = `in vec2 aPosition;
uniform vec4 uInputSize;
uniform vec4 uInputPixel;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
out vec2 v_rgbNW;
out vec2 v_rgbNE;
out vec2 v_rgbSW;
out vec2 v_rgbSE;
out vec2 v_rgbM;
out vec2 vFragCoord;
void main(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  gl_Position = vec4(position, 0.0, 1.0);
  vFragCoord = aPosition * (uOutputFrame.zw * uInputSize.zw) * uInputPixel.xy;
  vec2 inverseVP = uInputPixel.zw;
  v_rgbNW = (vFragCoord + vec2(-1.0, -1.0)) * inverseVP;
  v_rgbNE = (vFragCoord + vec2(1.0, -1.0)) * inverseVP;
  v_rgbSW = (vFragCoord + vec2(-1.0, 1.0)) * inverseVP;
  v_rgbSE = (vFragCoord + vec2(1.0, 1.0)) * inverseVP;
  v_rgbM = vec2(vFragCoord * inverseVP);
}`

/** Pixi v7's FXAA fragment (geeks3d's, without `texture2DLod`), in WebGL 2's words. */
const FXAA = `in vec2 v_rgbNW;
in vec2 v_rgbNE;
in vec2 v_rgbSW;
in vec2 v_rgbSE;
in vec2 v_rgbM;
in vec2 vFragCoord;
uniform sampler2D uTexture;
uniform highp vec4 uInputPixel;
out vec4 finalColor;
#define FXAA_REDUCE_MIN (1.0 / 128.0)
#define FXAA_REDUCE_MUL (1.0 / 8.0)
#define FXAA_SPAN_MAX 8.0
vec4 fxaa(sampler2D tex, vec2 fragCoord, vec2 inverseVP) {
  vec4 color;
  vec3 rgbNW = texture(tex, v_rgbNW).xyz;
  vec3 rgbNE = texture(tex, v_rgbNE).xyz;
  vec3 rgbSW = texture(tex, v_rgbSW).xyz;
  vec3 rgbSE = texture(tex, v_rgbSE).xyz;
  vec4 texColor = texture(tex, v_rgbM);
  vec3 rgbM = texColor.xyz;
  vec3 luma = vec3(0.299, 0.587, 0.114);
  float lumaNW = dot(rgbNW, luma);
  float lumaNE = dot(rgbNE, luma);
  float lumaSW = dot(rgbSW, luma);
  float lumaSE = dot(rgbSE, luma);
  float lumaM = dot(rgbM, luma);
  float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
  float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
  mediump vec2 dir;
  dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
  dir.y = ((lumaNW + lumaSW) - (lumaNE + lumaSE));
  float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * (0.25 * FXAA_REDUCE_MUL), FXAA_REDUCE_MIN);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = min(vec2(FXAA_SPAN_MAX, FXAA_SPAN_MAX), max(vec2(-FXAA_SPAN_MAX, -FXAA_SPAN_MAX), dir * rcpDirMin)) * inverseVP;
  vec3 rgbA = 0.5 * (
    texture(tex, fragCoord * inverseVP + dir * (1.0 / 3.0 - 0.5)).xyz +
    texture(tex, fragCoord * inverseVP + dir * (2.0 / 3.0 - 0.5)).xyz);
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    texture(tex, fragCoord * inverseVP + dir * -0.5).xyz +
    texture(tex, fragCoord * inverseVP + dir * 0.5).xyz);
  float lumaB = dot(rgbB, luma);
  if ((lumaB < lumaMin) || (lumaB > lumaMax))
    color = vec4(rgbA, texColor.a);
  else
    color = vec4(rgbB, texColor.a);
  return color;
}
void main() {
  finalColor = fxaa(uTexture, vFragCoord, uInputPixel.zw);
}`
