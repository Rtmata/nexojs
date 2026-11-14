import { buffer, type Buffer } from './buffer'
import type { Cable } from './cable'
import { targetSize, type Framebuffer } from './framebuffer'
import { program, type Program } from './program'
import { render, type UniformValue } from './render'
import type { Texture } from './texture'

/** A width and a height, in pixels. */
export interface Size {
  readonly width: number
  readonly height: number
}

export interface PassOptions {
  /**
   * The fragment shader, as Pixi writes a filter's: it reads `uTexture`
   * at `vTextureCoord` and writes `finalColor`. Without its own
   * `#version`, cable puts `#version 300 es` and high precision first.
   */
  readonly fragment: string
  /** Its own vertex shader, as Pixi's blur has; Pixi's default filter vertex otherwise. Headed as `fragment` is. */
  readonly vertex?: string
  readonly input: Texture
  /** A framebuffer to draw into; the surface when left out. */
  readonly target?: Framebuffer
  /**
   * The part of `input` and `target` used, from their corner (a lent
   * framebuffer is often bigger than what is in it): all of `input` by
   * default.
   */
  readonly area?: Size
  readonly uniforms?: Readonly<Record<string, UniformValue>>
  readonly samplers?: Readonly<Record<string, Texture>>
}

/**
 * One post-processing pass: `area` of `input` drawn through `fragment`
 * into the same corner of `target`. The shader gets Pixi's uniforms:
 * `uInputSize` and `uInputPixel` (`[width, height, 1 / width,
 * 1 / height]` of the whole input), `uInputClamp` (the last texture
 * coordinates inside `area`, to read no further), `uOutputFrame` and
 * `uOutputTexture`. Each fragment is compiled once per context.
 *
 *   pass(gpu, { fragment: INVERT, input: scene.texture, target: out })
 */
export function pass(gpu: Cable, options: PassOptions): void {
  const shader = programFor(gpu, options.vertex ?? VERTEX, options.fragment)
  render(gpu, {
    program: shader,
    attributes: { aPosition: { buffer: quadOf(gpu), size: 2 } },
    uniforms: { ...standard(gpu, shader, options), ...options.uniforms },
    samplers: { ...inputSampler(shader, options.input), ...options.samplers },
    vertices: 6,
    target: options.target,
  })
}

/** Pixi's filter uniforms, those the shader has. */
function standard(
  gpu: Cable,
  shader: Program,
  options: PassOptions,
): Record<string, UniformValue> {
  const all = pixiUniforms(options, targetSize(gpu, options.target))
  const had = Object.entries(all).filter(([name]) => shader.uniforms.has(name))
  return Object.fromEntries(had)
}

function pixiUniforms(options: PassOptions, out: Size) {
  const { width: w, height: h } = options.input
  const { width: aw, height: ah } = options.area ?? options.input
  return {
    uInputSize: [w, h, 1 / w, 1 / h],
    uInputPixel: [w, h, 1 / w, 1 / h],
    uInputClamp: [0.5 / w, 0.5 / h, (aw - 0.5) / w, (ah - 0.5) / h],
    uOutputFrame: [0, 0, aw, ah],
    uOutputTexture: [out.width, out.height, 1, 0],
  }
}

/** `uTexture`, when the shader reads it (a shader may only make pixels). */
function inputSampler(
  shader: Program,
  input: Texture,
): Record<string, Texture> {
  return shader.uniforms.has('uTexture') ? { uTexture: input } : {}
}

/** Each context's compiled passes, by their shaders. */
const programs = new WeakMap<Cable, Map<string, Program>>()

function programFor(gpu: Cable, vertex: string, fragment: string): Program {
  const known = programs.get(gpu) ?? new Map<string, Program>()
  programs.set(gpu, known)
  const key = `${vertex}\n--\n${fragment}`
  const source = { vertex: withHeader(vertex), fragment: withHeader(fragment) }
  const made = known.get(key) ?? program(gpu, source)
  known.set(key, made)
  return made
}

function withHeader(fragment: string): string {
  if (fragment.trimStart().startsWith('#version')) return fragment
  return `#version 300 es\nprecision highp float;\n${fragment}`
}

/** Pixi's filter vertex: the area's corner of the target, read from the input's same corner. */
const VERTEX = `in vec2 aPosition;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
out vec2 vTextureCoord;
void main() {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  gl_Position = vec4(position / uOutputTexture.xy * 2.0 - 1.0, 0.0, 1.0);
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
}`

/** Each context's square, two triangles from 0 to 1. */
const quads = new WeakMap<Cable, Buffer>()

function quadOf(gpu: Cable): Buffer {
  const square = new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1])
  const made = quads.get(gpu) ?? buffer(gpu, square)
  quads.set(gpu, made)
  return made
}
