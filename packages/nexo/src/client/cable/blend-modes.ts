import type { AdvancedBlendMode } from '../line/nodes'

/** A mode whose `B` takes and gives whole colours: `body` is the inside of `vec3 B(vec3 Cb, vec3 Cs)`. */
function fragment(body: string): string {
  return `${HEAD}vec3 B(vec3 Cb, vec3 Cs) {\n  ${body}\n}\n${MAIN}`
}

/** A mode that mixes each channel alone: `body` is the inside of `float B1(float Cb, float Cs)`. */
function separable(body: string): string {
  const channel = `float B1(float Cb, float Cs) {${body}\n}\n`
  const each = `return vec3(B1(Cb.r, Cs.r), B1(Cb.g, Cs.g), B1(Cb.b, Cs.b));`
  return `${HEAD}${channel}vec3 B(vec3 Cb, vec3 Cs) {\n  ${each}\n}\n${MAIN}`
}

/**
 * The inputs, and the spec's helpers for the modes that aren't separable
 * (hue, saturation, color, luminosity), as Pixi's `hslgl` writes them.
 */
const HEAD = `in vec2 vTextureCoord;
uniform sampler2D uTexture;
uniform sampler2D uBackTexture;
out vec4 finalColor;
float lum(vec3 c) { return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; }
vec3 clipColor(vec3 c) {
  float l = lum(c);
  float n = min(c.r, min(c.g, c.b));
  float x = max(c.r, max(c.g, c.b));
  if (n < 0.0) c = l + (c - l) * l / (l - n);
  if (x > 1.0) c = l + (c - l) * (1.0 - l) / (x - l);
  return c;
}
vec3 setLum(vec3 c, float l) { return clipColor(c + (l - lum(c))); }
float sat(vec3 c) { return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }
// c's channels in order smallest, middle, largest: the smallest becomes 0, the largest s
vec3 setSatSorted(vec3 c, float s) {
  if (c.z > c.x) return vec3(0.0, (c.y - c.x) * s / (c.z - c.x), s);
  return vec3(0.0);
}
// each sorted order, and back: gbr and brg undo each other (Pixi undoes them with themselves)
vec3 setSat(vec3 c, float s) {
  if (c.r <= c.g && c.r <= c.b)
    return c.g <= c.b ? setSatSorted(c.rgb, s).rgb : setSatSorted(c.rbg, s).rbg;
  if (c.g <= c.r && c.g <= c.b)
    return c.r <= c.b ? setSatSorted(c.grb, s).grb : setSatSorted(c.gbr, s).brg;
  return c.r <= c.g ? setSatSorted(c.brg, s).gbr : setSatSorted(c.bgr, s).bgr;
}
`

/** Unpremultiplied to mix, then the spec's source-over, premultiplied again. */
const MAIN = `void main() {
  vec4 source = texture(uTexture, vTextureCoord);
  vec4 back = texture(uBackTexture, vTextureCoord);
  vec3 Cs = source.a > 0.0 ? source.rgb / source.a : vec3(0.0);
  vec3 Cb = back.a > 0.0 ? back.rgb / back.a : vec3(0.0);
  vec3 mixed = clamp(B(Cb, Cs), 0.0, 1.0);
  vec3 rgb = source.rgb * (1.0 - back.a) + back.rgb * (1.0 - source.a) + source.a * back.a * mixed;
  finalColor = vec4(rgb, source.a + back.a * (1.0 - source.a));
}
`

/**
 * Each advanced blend mode as a pass's fragment shader, written as Pixi's
 * `BlendModeFilter`: `uTexture` is the node's picture, `uBackTexture` the
 * copy of what was drawn below it, both read at `vTextureCoord`. Its
 * `finalColor` is the two already mixed, so it is drawn back replacing
 * what was there (blend `none`).
 *
 * The mixing function `B(Cb, Cs)` of each mode is W3C Compositing and
 * Blending Level 1's where it has one, Pixi v8.23's for the rest. Where
 * they differ, the spec wins: `color-dodge` and `color-burn` with its
 * edge cases, `soft-light` with its `D(Cb)`; Pixi's `linear-light` uses
 * linear burn on both halves, here the upper half is linear dodge.
 * Colours are premultiplied, so each is divided by its alpha to mix
 * and composited as the spec's source-over:
 * `co = cs (1 − αb) + cb (1 − αs) + αs αb B(Cb, Cs)`.
 *
 *   pass(gpu, { fragment: BLEND_FRAGMENTS.overlay, input: node, samplers: { uBackTexture: back }, target })
 */
export const BLEND_FRAGMENTS: Readonly<Record<AdvancedBlendMode, string>> = {
  color: fragment(`return setLum(Cs, lum(Cb));`),
  'color-burn': separable(`
  if (Cb == 1.0) return 1.0;
  if (Cs == 0.0) return 0.0;
  return 1.0 - min(1.0, (1.0 - Cb) / Cs);`),
  'color-dodge': separable(`
  if (Cb == 0.0) return 0.0;
  if (Cs == 1.0) return 1.0;
  return min(1.0, Cb / (1.0 - Cs));`),
  darken: fragment(`return min(Cb, Cs);`),
  difference: fragment(`return abs(Cb - Cs);`),
  divide: separable(`return Cs > 0.0 ? clamp(Cb / Cs, 0.0, 1.0) : 1.0;`),
  exclusion: fragment(`return Cb + Cs - 2.0 * Cb * Cs;`),
  'hard-light': separable(`
  if (Cs <= 0.5) return Cb * 2.0 * Cs;
  float s = 2.0 * Cs - 1.0;
  return Cb + s - Cb * s;`),
  'hard-mix': separable(`return Cb + Cs >= 1.0 ? 1.0 : 0.0;`),
  hue: fragment(`return setLum(setSat(Cs, sat(Cb)), lum(Cb));`),
  lighten: fragment(`return max(Cb, Cs);`),
  'linear-burn': fragment(`return max(vec3(0.0), Cb + Cs - 1.0);`),
  'linear-dodge': fragment(`return min(vec3(1.0), Cb + Cs);`),
  'linear-light': fragment(`return clamp(Cb + 2.0 * Cs - 1.0, 0.0, 1.0);`),
  luminosity: fragment(`return setLum(Cb, lum(Cs));`),
  negation: fragment(`return 1.0 - abs(1.0 - Cb - Cs);`),
  overlay: separable(`
  if (Cb <= 0.5) return Cs * 2.0 * Cb;
  float b = 2.0 * Cb - 1.0;
  return Cs + b - Cs * b;`),
  'pin-light': separable(
    `return Cs <= 0.5 ? min(Cb, 2.0 * Cs) : max(Cb, 2.0 * Cs - 1.0);`,
  ),
  saturation: fragment(`return setLum(setSat(Cb, sat(Cs)), lum(Cb));`),
  'soft-light': separable(`
  if (Cs <= 0.5) return Cb - (1.0 - 2.0 * Cs) * Cb * (1.0 - Cb);
  float d = Cb <= 0.25 ? ((16.0 * Cb - 12.0) * Cb + 4.0) * Cb : sqrt(Cb);
  return Cb + (2.0 * Cs - 1.0) * (d - Cb);`),
  subtract: fragment(`return max(vec3(0.0), Cb - Cs);`),
  'vivid-light': separable(`
  if (Cs < 0.5) {
    float burn = 2.0 * Cs;
    if (Cb == 1.0) return 1.0;
    if (burn == 0.0) return 0.0;
    return 1.0 - min(1.0, (1.0 - Cb) / burn);
  }
  float dodge = 2.0 * (Cs - 0.5);
  if (Cb == 0.0) return 0.0;
  if (dodge == 1.0) return 1.0;
  return min(1.0, Cb / (1.0 - dodge));`),
}
