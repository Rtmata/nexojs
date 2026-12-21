/**
 * The text of the filter contract that is shader code. Internal: line,
 * cable and glass share it; it is not a public path, line's `node`
 * piece exports it.
 */

/**
 * Where a filter pass draws, as GLSL for the start of its vertex shader:
 * the inputs every pass gets (`aPosition`, 0 to 1 over the area, and
 * `uInputSize`, `uOutputFrame` and `uOutputTexture`, as Pixi's) and two
 * functions. `filterPosition()` is the area's corner in the target, at
 * `uOutputFrame.xy`, kept upright whether the target's rows run top
 * down (`uOutputTexture.z` 1) or bottom up (-1, the surface);
 * `filterTextureCoord()` is the corner in the input, from its top-left.
 * cable's default vertex is the one below; a filter's own vertex
 * (glass's blur, or one you write) starts the same way and adds what it
 * needs.
 *
 *   const vertex = `${FILTER_POSITION}
 *   out vec2 vTextureCoord;
 *   void main() {
 *     gl_Position = filterPosition();
 *     vTextureCoord = filterTextureCoord();
 *   }`
 */
export const FILTER_POSITION = `in vec2 aPosition;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
vec4 filterPosition() {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}
vec2 filterTextureCoord() {
  return aPosition * (uOutputFrame.zw * uInputSize.zw);
}`
