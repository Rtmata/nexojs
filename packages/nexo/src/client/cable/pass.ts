import { buffer, type Buffer } from './buffer'
import { current, type Cable } from './cable'
import { targetSize, type Framebuffer } from './framebuffer'
import { program, type Program } from './program'
import { render, type UniformValue } from './render'
import type { BlendMode, Stencil } from './state'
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
   * The part of `input` used, from its corner (a lent framebuffer is
   * often bigger than what is in it): all of `input` by default. It is
   * drawn the same size, in units, into `target` at `at`.
   */
  readonly area?: Size
  /**
   * Where `area`'s top-left corner lands in `target`, y down, in its real
   * pixels: its corner by default. The shader gets it as
   * `uOutputFrame.xy`, as Pixi gives a filter's last pass, drawn straight
   * where the picture ends up.
   */
  readonly at?: readonly [number, number]
  /**
   * Real pixels of `input` per unit of the sizes the shader gets: 1 by
   * default. A filter drawn at 2 real pixels per scene pixel passes 2,
   * and its shader measures every distance in scene pixels.
   */
  readonly resolution?: number
  /** Real pixels of `target` per unit: `resolution` when left out. A filter worked at half the scene's pixels draws its last pass into the scene's own. */
  readonly targetResolution?: number
  /** How it mixes with what `target` holds: `normal` by default. */
  readonly blend?: BlendMode
  /** Its part in a stencil mask: none by default. */
  readonly stencil?: Stencil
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
 * into `target` at `at`, mixed by `blend`. The shader gets Pixi's
 * uniforms: `uInputSize` (`[width, height, 1 / width, 1 / height]` of the
 * whole input, in units of `resolution` real pixels), `uOutputFrame`
 * (`at` and `area`) and `uOutputTexture` (`target`'s size) in the same
 * units, each texture at its own resolution, so a distance in the shader
 * is in those units at any resolution, as Pixi's points; `uInputPixel`
 * (the input's size in real pixels, for maths on single texels),
 * `uInputClamp` (the last texture coordinates inside `area`, half a real
 * pixel in, to read no further) and `uGlobalFrame` (where `area` sits in
 * the whole target, in real pixels: `globalFrame`). It reads `input` as
 * `uTexture` and `filterInput` as `uFilterInput`, each only when the
 * shader declares it. Each fragment is compiled once per context.
 *
 *   pass(gpu, { fragment: INVERT, input: scene.texture, target: out })
 */
export function pass(gpu: Cable, options: PassOptions): void {
  const read = { input: options.input, filterInput: options.filterInput }
  for (const [name, texture] of Object.entries(read))
    if (texture?.rowsBottomUp)
      throw new Error(
        `cable: pass: passes read their ${name} top row first, as Pixi's filters do (vTextureCoord y 0 at the top); this is a framebuffer made without topRowFirst: make it with topRowFirst, or draw its texture with a sprite into one that is`,
      )
  const { resolution, targetResolution } = options
  for (const [name, value] of Object.entries({ resolution, targetResolution }))
    if (value !== undefined && !(Number.isFinite(value) && value > 0))
      throw new Error(
        `cable: pass: ${name} is ${value}; it's real pixels per unit, a number above 0`,
      )
  drawPass(gpu, options)
}

/**
 * The pass itself, into any target: `upscale` uses it with its own
 * vertex, which turns the picture over for a target storing its top row
 * first.
 */
export function drawPass(gpu: Cable, options: PassOptions): void {
  const shaderProgram = programFor(gpu, options)
  // its uniforms are read below, to give it only the values and textures it
  // has: one compiled while the context was lost has none until made again
  current(gpu, shaderProgram)
  render(gpu, {
    program: shaderProgram,
    attributes: { aPosition: { buffer: quadOf(gpu), size: 2 } },
    uniforms: {
      ...standard(gpu, shaderProgram, options),
      ...options.uniforms,
    },
    samplers: samplersOf(shaderProgram, options),
    vertices: 6,
    target: options.target,
    blend: options.blend,
    stencil: options.stencil,
  })
}

/** Pixi's filter uniforms, those the shader has. */
function standard(
  gpu: Cable,
  shaderProgram: Program,
  options: PassOptions,
): Record<string, UniformValue> {
  const rowsBottomUp = options.target?.texture.rowsBottomUp ?? true // the surface's do
  const rowsSign = rowsBottomUp ? -1 : 1
  const all = pixiUniforms(options, targetSize(gpu, options.target), rowsSign)
  const had = Object.entries(all).filter(([name]) =>
    shaderProgram.uniforms.has(name),
  )
  return Object.fromEntries(had)
}

/**
 * Sizes in units: of `resolution` real pixels for the input's, of
 * `targetResolution` for the target's; `uInputPixel` and `uInputClamp`
 * in real pixels. `uOutputTexture.z` is Pixi's: 1 when the
 * target's top row is first, -1 when its rows run bottom up (the
 * surface), so the vertex keeps the picture upright in either.
 */
function pixiUniforms(options: PassOptions, out: Size, rowsSign: number) {
  const { width: w, height: h } = options.input
  const { width: aw, height: ah } = options.area ?? options.input
  const k = options.resolution ?? 1
  const kOut = options.targetResolution ?? k
  const [x, y] = options.at ?? [0, 0]
  return {
    uInputSize: [w / k, h / k, k / w, k / h],
    uInputPixel: [w, h, 1 / w, 1 / h],
    uInputClamp: [0.5 / w, 0.5 / h, (aw - 0.5) / w, (ah - 0.5) / h],
    uOutputFrame: [x / kOut, y / kOut, aw / k, ah / k],
    uOutputTexture: [out.width / kOut, out.height / kOut, rowsSign, 0],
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
  shaderProgram: Program,
  options: PassOptions,
): Record<string, Texture> {
  const { input, filterInput = input, samplers } = options
  const all = { uTexture: input, uFilterInput: filterInput, ...samplers }
  const bound = Object.entries(all).filter(
    ([name]) => !RESERVED.has(name) || shaderProgram.uniforms.has(name),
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
  const made =
    gpu.kept.passPrograms.get(key) ?? program(gpu, { vertex, fragment }) // program adds the header when it is missing
  gpu.kept.passPrograms.set(key, made)
  return made
}

/** Pixi's filter vertex: the area at `uOutputFrame.xy` in the target, read from the input's top-left. */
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
