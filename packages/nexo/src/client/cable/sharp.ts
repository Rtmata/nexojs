/**
 * Sharp-bilinear, as RetroArch's sharp-bilinear-simple (rsn8887's
 * Sharp-Bilinear-Shaders), in GLSL: where to read a linearly sampled
 * texture so each texel is drawn as a block of `prescale` screen pixels
 * (the whole number it covers, at least 1) and only what is left over at
 * its edge is blended. At a whole scale it reads texel centres: the same
 * as `nearest`. Shared by the batch's `sampleTexture` and `upscale`.
 *
 * `uvPerPixel` is `fwidth(uv)`: taken by the caller where every pixel
 * runs the same code, as derivatives are undefined inside a branch some
 * pixels skip. The 0.001 keeps a scale of exactly 2 at 2 when the
 * derivative comes out a hair short.
 */
export const SHARP_UV = `highp vec2 sharpUv(highp vec2 uv, highp vec2 size, highp vec2 uvPerPixel) {
  highp vec2 texel = uv * size;
  highp vec2 pixelsPerTexel = 1.0 / max(uvPerPixel * size, 1e-6);
  highp vec2 prescale = max(floor(pixelsPerTexel + 0.001), 1.0);
  highp vec2 plateau = 0.5 - 0.5 / prescale;
  highp vec2 fromCentre = fract(texel) - 0.5;
  highp vec2 blended = (fromCentre - clamp(fromCentre, -plateau, plateau)) * prescale;
  return (floor(texel) + blended + 0.5) / size;
}
`
