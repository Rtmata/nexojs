import { buffer, type Buffer } from './buffer'
import { current, type Cable } from './cable'
import { rowsBottomUp, targetSize, type Framebuffer } from './framebuffer'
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
  /**
   * What the filter this pass belongs to received, before its first pass:
   * a shader that declares `uFilterInput` reads it there (a bloom adds
   * the node back over its blur). `input` when left out: a pass alone is
   * its own filter. Read at `vTextureCoord`, so it is `input`'s size.
   */
  readonly filterInput?: Texture
  /** A framebuffer to draw into; the surface when left out. */
  readonly target?: Framebuffer
  /**
   * The part of `input` and `target` used, from their corner (a lent
   * framebuffer is often bigger than what is in it): all of `input` by
   * default.
   */
  readonly area?: Size
  /**
   * Real pixels of `input` and `target` per unit of the sizes the shader
   * gets: 1 by default. A filter drawn at 2 real pixels per scene pixel
   * passes 2, and its shader measures every distance in scene pixels.
   */
  readonly resolution?: number
  /**
   * Where `area`'s top-left corner sits in the whole target the picture
   * ends up in, and that whole target's size: `[x, y, width, height]` in
   * its real pixels, given to the shader as `uGlobalFrame` (Pixi's name).
   * A pattern fixed to the screen reads its pixel there, the same in
   * every pass: `uGlobalFrame.xy + floor(vTextureCoord * uInputPixel.xy) + 0.5`.
   * The pass's own target, from its corner, when left out.
   */
  readonly globalFrame?: readonly [number, number, number, number]
  readonly uniforms?: Readonly<Record<string, UniformValue>>
  readonly samplers?: Readonly<Record<string, Texture>>
}

/**
 * One post-processing pass: `area` of `input` drawn through `fragment`
 * into the same corner of `target`. The shader gets Pixi's uniforms:
 * `uInputSize` (`[width, height, 1 / width, 1 / height]` of the whole
 * input, in units of `resolution` real pixels), `uOutputFrame` (`area`)
 * and `uOutputTexture` (`target`'s size) in the same units, so a
 * distance in the shader is in those units at any resolution, as Pixi's
 * points; `uInputPixel` (the input's size in real pixels, for maths on
 * single texels), `uInputClamp` (the last texture coordinates inside
 * `area`, half a real pixel in, to read no further) and `uGlobalFrame`
 * (where `area` sits in the whole target, in real pixels: `globalFrame`). It reads `input` as `uTexture` and `filterInput` as
 * `uFilterInput`, each only when the shader declares it. Each fragment
 * is compiled once per context.
 *
 *   pass(gpu, { fragment: INVERT, input: scene.texture, target: out })
 */
export function pass(gpu: Cable, options: PassOptions): void {
  const read = { input: options.input, filterInput: options.filterInput }
  for (const [name, texture] of Object.entries(read))
    if (texture && rowsBottomUp(gpu, texture))
      throw new Error(
        `cable: pass: passes read their ${name} top row first, as Pixi's filters do (vTextureCoord y 0 at the top); this is a framebuffer made without topRowFirst: make it with topRowFirst, or draw its texture with a sprite into one that is`,
      )
  drawPass(gpu, options)
}

/**
 * The pass itself, into any target: `upscale` uses it with its own
 * vertex, which turns the picture over for a target storing its top row
 * first.
 */
export function drawPass(gpu: Cable, options: PassOptions): void {
  const shader = programFor(gpu, options)
  // its uniforms are read below, to give it only the values and textures it
  // has: one compiled while the context was lost has none until made again
  current(gpu, shader)
  render(gpu, {
    program: shader,
    attributes: { aPosition: { buffer: quadOf(gpu), size: 2 } },
    uniforms: { ...standard(gpu, shader, options), ...options.uniforms },
    samplers: samplersOf(shader, options),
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
  const rowsSign = options.target?.topRowFirst ? 1 : -1
  const all = pixiUniforms(options, targetSize(gpu, options.target), rowsSign)
  const had = Object.entries(all).filter(([name]) => shader.uniforms.has(name))
  return Object.fromEntries(had)
}

/**
 * Sizes in units of `resolution` real pixels, but `uInputPixel` and
 * `uInputClamp`, in real ones. `uOutputTexture.z` is Pixi's: 1 when the
 * target's top row is first, -1 when its rows run bottom up (the
 * surface), so the vertex keeps the picture upright in either.
 */
function pixiUniforms(options: PassOptions, out: Size, rowsSign: number) {
  const { width: w, height: h } = options.input
  const { width: aw, height: ah } = options.area ?? options.input
  const k = options.resolution ?? 1
  return {
    uInputSize: [w / k, h / k, k / w, k / h],
    uInputPixel: [w, h, 1 / w, 1 / h],
    uInputClamp: [0.5 / w, 0.5 / h, (aw - 0.5) / w, (ah - 0.5) / h],
    uOutputFrame: [0, 0, aw / k, ah / k],
    uOutputTexture: [out.width / k, out.height / k, rowsSign, 0],
    uGlobalFrame: options.globalFrame ?? [0, 0, out.width, out.height],
  }
}

/**
 * The pass's samplers. The reserved ones — `uTexture`, `uFilterInput`,
 * and `uBackTexture`, which island gives every pass of a filter with
 * `backdrop` — are bound only where the shader declares them (a pass may
 * only make pixels, or blur what the first pass drew); any other name
 * the shader lacks throws, as a typo would.
 */
function samplersOf(
  shader: Program,
  options: PassOptions,
): Record<string, Texture> {
  const { input, filterInput = input, samplers } = options
  const all = { uTexture: input, uFilterInput: filterInput, ...samplers }
  const bound = Object.entries(all).filter(
    ([name]) => !RESERVED.has(name) || shader.uniforms.has(name),
  )
  return Object.fromEntries(bound)
}

const RESERVED = new Set(['uTexture', 'uFilterInput', 'uBackTexture'])

/**
 * The program a pass with these shaders draws with, compiled the first
 * time it is asked for on `gpu` and kept: Pixi's filter vertex when
 * `vertex` is left out.
 */
export function programFor(
  gpu: Cable,
  shaders: { readonly vertex?: string; readonly fragment: string },
): Program {
  const { vertex = VERTEX, fragment } = shaders
  const key = `${vertex}\n--\n${fragment}`
  const source = { vertex: withHeader(vertex), fragment: withHeader(fragment) }
  const made = gpu.kept.passPrograms.get(key) ?? program(gpu, source)
  gpu.kept.passPrograms.set(key, made)
  return made
}

function withHeader(fragment: string): string {
  if (fragment.trimStart().startsWith('#version')) return fragment
  return `#version 300 es\nprecision highp float;\n${fragment}`
}

/** Pixi's filter vertex: the area at the target's top-left, read from the input's top-left. */
const VERTEX = `in vec2 aPosition;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
out vec2 vTextureCoord;
void main() {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  gl_Position = vec4(position, 0.0, 1.0);
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
}`

function quadOf(gpu: Cable): Buffer {
  const square = new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1])
  gpu.kept.passQuad ??= buffer(gpu, square)
  return gpu.kept.passQuad
}
