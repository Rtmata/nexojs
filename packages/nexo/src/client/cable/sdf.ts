/**
 * A batch fragment for signed-distance glyphs (`batch(gpu, { fragment:
 * SDF_FRAGMENT })`): distances in the red channel, 0.5 at the edge; solid
 * inside, fading over about one screen pixel (`fwidth`), so a glyph stays
 * sharp at any scale. What island's `bitmapText` draws with.
 */
export const SDF_FRAGMENT = `void main() {
  float d = sampleTexture(v_uv).r;
  float w = max(0.5 * fwidth(d), 0.0001);
  color = v_tint * smoothstep(0.5 - w, 0.5 + w, d);
}
`
