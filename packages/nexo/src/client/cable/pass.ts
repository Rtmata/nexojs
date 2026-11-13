import { buffer, type Buffer } from './buffer'
import type { Cable } from './cable'
import type { Framebuffer } from './framebuffer'
import { program, type Program } from './program'
import { render, type UniformValue } from './render'
import type { Texture } from './texture'

export interface PassOptions {
  /**
   * The fragment shader, as Pixi writes a filter's: it reads `uTexture`
   * at `vTextureCoord` and writes `finalColor`; `uInputSize` is
   * `[width, height, 1 / width, 1 / height]` of `input`. Without its own
   * `#version`, cable puts `#version 300 es` and high precision first.
   */
  readonly fragment: string
  readonly input: Texture
  /** A framebuffer to draw into; the surface when left out. */
  readonly target?: Framebuffer
  readonly uniforms?: Readonly<Record<string, UniformValue>>
  readonly samplers?: Readonly<Record<string, Texture>>
}

/**
 * One post-processing pass: `input` drawn whole through `fragment`, over
 * all of `target`. Each fragment is compiled once per context.
 *
 *   pass(gpu, { fragment: INVERT, input: scene.texture, target: out })
 */
export function pass(gpu: Cable, options: PassOptions): void {
  const shader = programFor(gpu, options.fragment)
  render(gpu, {
    program: shader,
    attributes: { aPosition: { buffer: quadOf(gpu), size: 2 } },
    uniforms: { ...inputSize(shader, options.input), ...options.uniforms },
    samplers: { ...inputSampler(shader, options.input), ...options.samplers },
    vertices: 6,
    target: options.target,
  })
}

/** `uInputSize`, when the shader reads it. */
function inputSize(
  shader: Program,
  input: Texture,
): Record<string, UniformValue> {
  if (!shader.uniforms.has('uInputSize')) return {}
  const { width: w, height: h } = input
  return { uInputSize: [w, h, 1 / w, 1 / h] }
}

/** `uTexture`, when the shader reads it (a shader may only make pixels). */
function inputSampler(
  shader: Program,
  input: Texture,
): Record<string, Texture> {
  return shader.uniforms.has('uTexture') ? { uTexture: input } : {}
}

/** Each context's compiled passes, by their fragment. */
const programs = new WeakMap<Cable, Map<string, Program>>()

function programFor(gpu: Cable, fragment: string): Program {
  const known = programs.get(gpu) ?? new Map<string, Program>()
  programs.set(gpu, known)
  const source = { vertex: VERTEX, fragment: withHeader(fragment) }
  const made = known.get(fragment) ?? program(gpu, source)
  known.set(fragment, made)
  return made
}

function withHeader(fragment: string): string {
  if (fragment.trimStart().startsWith('#version')) return fragment
  return `#version 300 es\nprecision highp float;\n${fragment}`
}

/** `vTextureCoord` goes 0 to 1 over the whole target, as the texture's own coordinates. */
const VERTEX = `#version 300 es
in vec2 aPosition;
out vec2 vTextureCoord;
void main() {
  vTextureCoord = aPosition;
  gl_Position = vec4(aPosition * 2.0 - 1.0, 0.0, 1.0);
}`

/** Each context's square, two triangles from 0 to 1. */
const quads = new WeakMap<Cable, Buffer>()

function quadOf(gpu: Cable): Buffer {
  const square = new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1])
  const made = quads.get(gpu) ?? buffer(gpu, square)
  quads.set(gpu, made)
  return made
}
