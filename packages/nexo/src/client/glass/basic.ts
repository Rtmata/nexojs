import type { Filter } from '../line/nodes'
import { filter, type FilterOptions } from './filter'

/**
 * The node drawn as it is, through a filter of its own: one flat picture,
 * so its alpha or blend applies to it as a whole.
 *
 *   panel.filters = [passthrough()]
 */
export function passthrough(options: FilterOptions = {}): Filter {
  return filter({ fragment: PASSTHROUGH, ...options })
}

/**
 * The node faded as one flat picture (`uAlpha`): where its parts overlap
 * they don't show through each other, as they do with the node's `alpha`.
 *
 *   const fade = alpha({ alpha: 0.5 })
 *   fade.uniforms.uAlpha = 0.25
 */
export function alpha(
  options: FilterOptions & { alpha?: number } = {},
): Filter {
  const { alpha: value = 1, ...rest } = options
  const uniforms = { uAlpha: value, ...rest.uniforms }
  return filter({ fragment: ALPHA, ...rest, uniforms })
}

const PASSTHROUGH = `in vec2 vTextureCoord;
uniform sampler2D uTexture;
out vec4 finalColor;
void main() { finalColor = texture(uTexture, vTextureCoord); }
`

const ALPHA = `in vec2 vTextureCoord;
uniform sampler2D uTexture;
uniform float uAlpha;
out vec4 finalColor;
void main() { finalColor = texture(uTexture, vTextureCoord) * uAlpha; }
`
