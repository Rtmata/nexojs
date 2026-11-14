/**
 * A soft mask as a filter pass's fragment, as Pixi's `MaskFilter` writes
 * one: the node's picture (`uTexture`) kept as much as the mask's
 * picture (`uMaskTexture`, the same size and place) says at each pixel.
 * `uChannel` 1 reads its alpha, 0 its red; `uInverse` 1 keeps 1 minus
 * it. Both pictures are premultiplied, so all four of the node's
 * components are multiplied, and the red read is already times its
 * alpha (Pixi multiplies by alpha once more; opaque masks don't differ).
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
  float kept = uChannel == 1.0 ? mask.a : mask.r;
  if (uInverse == 1.0) kept = 1.0 - kept;
  finalColor = texture(uTexture, vTextureCoord) * kept;
}
`
