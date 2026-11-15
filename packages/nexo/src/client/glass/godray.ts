import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pointOf } from './point'

/** Rays of light, as pixi-filters' `GodrayFilter`: change any field whenever you like. */
export interface GodrayFilter extends Filter {
  /** Which way parallel rays fall, in radians, clockwise from the right: π / 6 (30°) by default. pixi-filters takes degrees: wrap a ported number in `radians()`. */
  angle: number
  /** How bright the rays are against the dark between them, 0 to 1: 0.5 by default. */
  gain: number
  /** How fine the rays' detail is: 2.5 by default. */
  lacunarity: number
  /** Parallel rays along `angle` (true, the default), or rays from `center`. */
  parallel: boolean
  /** Where the rays come from when not parallel, `[x, y]` in the filter's pixels from its top left: `[0, 0]` by default. */
  center: [number, number]
  /** Where the rays are in their drift: advance it to move them. 0 by default. */
  time: number
  /** How much of the light shows, 0 to 1: 1 by default. */
  alpha: number
}

export interface GodrayOptions extends FilterOptions {
  readonly angle?: number
  readonly gain?: number
  readonly lacunarity?: number
  readonly parallel?: boolean
  readonly center?: readonly [number, number]
  readonly time?: number
  readonly alpha?: number
}

/**
 * Light falling over the node, as pixi-filters' `GodrayFilter` (its
 * defaults, its shader): rays of Perlin noise added to the colours,
 * fading toward the bottom. Nothing moves by itself: advance `time` in
 * your ticker.
 *
 *   const light = godray({ angle: radians(45), gain: 0.6 })
 *   forest.filters = [light]
 *   ticker(({ dt }) => {
 *     light.time += dt / 1000
 *     draw(renderer, stage)
 *   }, { signal })
 */
export function godray(options: GodrayOptions = {}): GodrayFilter {
  const { angle = Math.PI / 6, gain = 0.5, lacunarity = 2.5, ...rest } = options
  const {
    parallel = true,
    center = [0, 0],
    time = 0,
    alpha = 1,
    ...settings
  } = rest
  const fields = { angle, gain, lacunarity, parallel, time, alpha }
  return {
    ...filterBase(settings),
    ...fields,
    center: pointOf(center, "godray's center"),
    make,
  }
}

/**
 * One pass; no padding, as pixi-filters'. The light is the angle's
 * direction when parallel, the centre when not, as pixi-filters' `apply`
 * picks it.
 */
function make(light: GodrayFilter): FilterPlan {
  const uniforms = {
    uLight: light.parallel
      ? [Math.cos(light.angle), Math.sin(light.angle)]
      : pointOf(light.center, "godray's center"),
    uParallel: light.parallel ? 1 : 0,
    uTime: light.time,
    uRay: [light.gain, light.lacunarity, light.alpha],
  }
  return { passes: [{ fragment: GODRAY, uniforms }], padding: 0 }
}

/**
 * pixi-filters' godray fragment, with its Perlin noise. pixi-filters
 * fills `uDimensions` with the input's frame size and `uAspect` with its
 * height over its width on every draw; here that is the area being
 * filtered, which every pass already gets as `uOutputFrame.zw`. Its
 * `coord` runs y down from the top; the filter's texture rows run bottom
 * up (Pixi's run top down): hence the `1.0 -` on `coord.y`.
 */
const GODRAY = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uParallel;
uniform vec2 uLight;
uniform float uTime;
uniform vec3 uRay;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
vec3 mod289(vec3 x)
{
    return x - floor(x * (1.0 / 289.0)) * 289.0;
}
vec4 mod289(vec4 x)
{
    return x - floor(x * (1.0 / 289.0)) * 289.0;
}
vec4 permute(vec4 x)
{
    return mod289(((x * 34.0) + 1.0) * x);
}
vec4 taylorInvSqrt(vec4 r)
{
    return 1.79284291400159 - 0.85373472095314 * r;
}
vec3 fade(vec3 t)
{
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}
// Classic Perlin noise, periodic variant
float pnoise(vec3 P, vec3 rep)
{
    vec3 Pi0 = mod(floor(P), rep); // Integer part, modulo period
    vec3 Pi1 = mod(Pi0 + vec3(1.0), rep); // Integer part + 1, mod period
    Pi0 = mod289(Pi0);
    Pi1 = mod289(Pi1);
    vec3 Pf0 = fract(P); // Fractional part for interpolation
    vec3 Pf1 = Pf0 - vec3(1.0); // Fractional part - 1.0
    vec4 ix = vec4(Pi0.x, Pi1.x, Pi0.x, Pi1.x);
    vec4 iy = vec4(Pi0.yy, Pi1.yy);
    vec4 iz0 = Pi0.zzzz;
    vec4 iz1 = Pi1.zzzz;
    vec4 ixy = permute(permute(ix) + iy);
    vec4 ixy0 = permute(ixy + iz0);
    vec4 ixy1 = permute(ixy + iz1);
    vec4 gx0 = ixy0 * (1.0 / 7.0);
    vec4 gy0 = fract(floor(gx0) * (1.0 / 7.0)) - 0.5;
    gx0 = fract(gx0);
    vec4 gz0 = vec4(0.5) - abs(gx0) - abs(gy0);
    vec4 sz0 = step(gz0, vec4(0.0));
    gx0 -= sz0 * (step(0.0, gx0) - 0.5);
    gy0 -= sz0 * (step(0.0, gy0) - 0.5);
    vec4 gx1 = ixy1 * (1.0 / 7.0);
    vec4 gy1 = fract(floor(gx1) * (1.0 / 7.0)) - 0.5;
    gx1 = fract(gx1);
    vec4 gz1 = vec4(0.5) - abs(gx1) - abs(gy1);
    vec4 sz1 = step(gz1, vec4(0.0));
    gx1 -= sz1 * (step(0.0, gx1) - 0.5);
    gy1 -= sz1 * (step(0.0, gy1) - 0.5);
    vec3 g000 = vec3(gx0.x, gy0.x, gz0.x);
    vec3 g100 = vec3(gx0.y, gy0.y, gz0.y);
    vec3 g010 = vec3(gx0.z, gy0.z, gz0.z);
    vec3 g110 = vec3(gx0.w, gy0.w, gz0.w);
    vec3 g001 = vec3(gx1.x, gy1.x, gz1.x);
    vec3 g101 = vec3(gx1.y, gy1.y, gz1.y);
    vec3 g011 = vec3(gx1.z, gy1.z, gz1.z);
    vec3 g111 = vec3(gx1.w, gy1.w, gz1.w);
    vec4 norm0 = taylorInvSqrt(vec4(dot(g000, g000), dot(g010, g010), dot(g100, g100), dot(g110, g110)));
    g000 *= norm0.x;
    g010 *= norm0.y;
    g100 *= norm0.z;
    g110 *= norm0.w;
    vec4 norm1 = taylorInvSqrt(vec4(dot(g001, g001), dot(g011, g011), dot(g101, g101), dot(g111, g111)));
    g001 *= norm1.x;
    g011 *= norm1.y;
    g101 *= norm1.z;
    g111 *= norm1.w;
    float n000 = dot(g000, Pf0);
    float n100 = dot(g100, vec3(Pf1.x, Pf0.yz));
    float n010 = dot(g010, vec3(Pf0.x, Pf1.y, Pf0.z));
    float n110 = dot(g110, vec3(Pf1.xy, Pf0.z));
    float n001 = dot(g001, vec3(Pf0.xy, Pf1.z));
    float n101 = dot(g101, vec3(Pf1.x, Pf0.y, Pf1.z));
    float n011 = dot(g011, vec3(Pf0.x, Pf1.yz));
    float n111 = dot(g111, Pf1);
    vec3 fade_xyz = fade(Pf0);
    vec4 n_z = mix(vec4(n000, n100, n010, n110), vec4(n001, n101, n011, n111), fade_xyz.z);
    vec2 n_yz = mix(n_z.xy, n_z.zw, fade_xyz.y);
    float n_xyz = mix(n_yz.x, n_yz.y, fade_xyz.x);
    return 2.2 * n_xyz;
}
float turb(vec3 P, vec3 rep, float lacunarity, float gain)
{
    float sum = 0.0;
    float sc = 1.0;
    float totalgain = 1.0;
    for (float i = 0.0; i < 6.0; i++)
    {
        sum += totalgain * pnoise(P * sc, rep);
        sc *= lacunarity;
        totalgain *= gain;
    }
    return abs(sum);
}
void main(void) {
  vec2 uDimensions = uOutputFrame.zw;
  float uAspect = uDimensions.y / uDimensions.x;
  bool parallel = uParallel > 0.5;
  vec2 coord = vTextureCoord * uInputSize.xy / uDimensions;
  coord.y = 1.0 - coord.y;
  float d;
  if (parallel) {
    float _cos = uLight.x;
    float _sin = uLight.y;
    d = (_cos * coord.x) + (_sin * coord.y * uAspect);
  } else {
    float dx = coord.x - uLight.x / uDimensions.x;
    float dy = (coord.y - uLight.y / uDimensions.y) * uAspect;
    float dis = sqrt(dx * dx + dy * dy) + 0.00001;
    d = dy / dis;
  }
  float gain = uRay[0];
  float lacunarity = uRay[1];
  float alpha = uRay[2];
  vec3 dir = vec3(d, d, 0.0);
  float noise = turb(dir + vec3(uTime, 0.0, 62.1 + uTime) * 0.05, vec3(480.0, 320.0, 480.0), lacunarity, gain);
  noise = mix(noise, 0.0, 0.3);
  vec4 mist = vec4(vec3(noise), 1.0) * (1.0 - coord.y);
  mist.a = 1.0;
  mist *= alpha;
  finalColor = texture(uTexture, vTextureCoord) + mist;
}`
