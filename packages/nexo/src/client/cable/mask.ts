/**
 * A soft mask as a filter pass's fragment, as Pixi's `MaskFilter` writes
 * one: the node's picture (`uTexture`) kept as much as the mask's
 * picture (`uMaskTexture`, the same size and place) says at each pixel.
 * `uChannel` 1 reads its alpha, 2 its luminance (CSS's `mask-mode:
 * luminance`: 0.2126 red + 0.7152 green + 0.0722 blue), 0 its red times
 * its alpha; `uInverse` 1 keeps 1 minus it. Both pictures are
 * premultiplied, so all four of the node's components are multiplied,
 * and the luminance read is already times the mask's alpha, as CSS's
 * is. The red is multiplied by the alpha once more because Pixi's
 * default mask reads it so: a see-through red picture masks as its
 * alpha squared, as there (opaque masks read their red alone).
 *
 *   pass(gpu, { fragment: MASK_FRAGMENT, input: node.texture, target,
 *     samplers: { uMaskTexture: mask.texture }, uniforms: { uChannel: 1, uInverse: 0 } })
 */
export const MASK_FRAGMENT = `in vec2 vTextureCoord;
uniform sampler2D uTexture;
uniform sampler2D uMaskTexture;
uniform float uChannel;
uniform float uInverse;
out vec4 finalColor;
void main() {
  vec4 mask = texture(uMaskTexture, vTextureCoord);
  float kept = uChannel == 1.0 ? mask.a
    : uChannel == 2.0 ? dot(mask.rgb, vec3(0.2126, 0.7152, 0.0722))
    : mask.r * mask.a;
  if (uInverse == 1.0) kept = 1.0 - kept;
  finalColor = texture(uTexture, vTextureCoord) * kept;
}
`
