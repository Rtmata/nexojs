import { keep, type Cable } from './cable'

export interface ProgramSource {
  /** GLSL ES 3.00 vertex shader (`#version 300 es`). */
  readonly vertex: string
  /** GLSL ES 3.00 fragment shader (`#version 300 es`). */
  readonly fragment: string
}

/** Where a uniform is, and its GLSL type (`gl.FLOAT_VEC4`…), so a value is written the right way. */
export interface Uniform {
  readonly location: WebGLUniformLocation
  readonly type: number
}

/**
 * A linked shader program and where its inputs are: attribute and
 * uniform names as GLSL writes them. All three are made again from its
 * shaders on its first use after a lost context comes back.
 */
export interface Program {
  handle: WebGLProgram
  attributes: ReadonlyMap<string, number>
  uniforms: ReadonlyMap<string, Uniform>
}

/**
 * A vertex and a fragment shader, compiled and linked. A mistake throws
 * with the driver's message and the source line it points at, numbered.
 * Freed with the context, or with `signal`. It keeps its shaders: made
 * while the context is lost, or used after it comes back, it is compiled
 * again then; if they don't compile then, every draw with it throws that
 * mistake, not only the first.
 *
 *   const shader = program(gpu, { vertex, fragment })
 */
export function program(
  gpu: Cable,
  source: ProgramSource,
  options: { readonly signal?: AbortSignal } = {},
): Program {
  const { gl } = gpu
  /** The program, and where each of its attributes and uniforms is. */
  const linkProgram = (): Program => {
    const handle = linked(gl, [
      compiled(gl, gl.VERTEX_SHADER, withHeader(source.vertex), 'vertex'),
      compiled(gl, gl.FRAGMENT_SHADER, withHeader(source.fragment), 'fragment'),
    ])
    const attributes = attributesOf(gl, handle)
    return { handle, attributes, uniforms: uniformsOf(gl, handle) }
  }
  const made = linkProgram()
  keep(gpu, made, {
    remake: () => {
      try {
        Object.assign(made, linkProgram())
        gpu.kept.brokenPrograms.delete(made)
      } catch (error) {
        gpu.kept.brokenPrograms.set(made, error as Error) // it keeps its handle from the lost context: `current` throws this on every draw instead
        throw error
      }
    },
    free: () => gl.deleteProgram(made.handle),
    signal: options.signal,
  })
  return made
}

function compiled(
  gl: WebGL2RenderingContext,
  type: number,
  text: string,
  stage: string,
): WebGLShader {
  const shader = gl.createShader(type)!
  gl.shaderSource(shader, text)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  if (gl.isContextLost()) return shader // nothing compiles now: it is compiled again when the context is back
  const log = gl.getShaderInfoLog(shader) ?? ''
  gl.deleteShader(shader)
  throw new Error(
    `cable: the ${stage} shader doesn't compile: ${pointed(log, text)}${olderWords(text)}`,
  )
}

/**
 * GLSL ES 1.00's words in a shader that doesn't compile, and what each
 * becomes in 3.00, which cable compiles: an older Pixi filter's shader
 * is written so, and the driver only says the first word is wrong. Empty
 * when it has none.
 */
function olderWords(text: string): string {
  const changes = Object.entries(ES_300_FOR)
    .filter(([word]) => new RegExp(`\\b${word}\\b`).test(text))
    .map(([word, becomes]) => `${word} becomes ${becomes}`)
  if (changes.length === 0) return ''
  return `\ncable compiles GLSL ES 3.00, and this shader uses GLSL ES 1.00 words: ${changes.join('; ')}`
}

const ES_300_FOR = {
  texture2D: 'texture',
  gl_FragColor: 'an out vec4 of its own, such as finalColor',
  varying: 'in (out in a vertex shader)',
  attribute: 'in',
}

function linked(
  gl: WebGL2RenderingContext,
  shaders: WebGLShader[],
): WebGLProgram {
  const handle = gl.createProgram()!
  for (const shader of shaders) gl.attachShader(handle, shader)
  gl.linkProgram(handle)
  for (const shader of shaders) gl.deleteShader(shader) // the program keeps what it needs
  if (gl.getProgramParameter(handle, gl.LINK_STATUS)) return handle
  if (gl.isContextLost()) return handle // nothing links now: it is linked again when the context is back
  const log = gl.getProgramInfoLog(handle) ?? ''
  gl.deleteProgram(handle)
  throw new Error(`cable: the shaders don't link together: ${log.trim()}`)
}

/** The driver's message, and the line it names (`ERROR: 0:7:`) quoted from the source. */
function pointed(log: string, source: string): string {
  const line = Number(/ERROR: \d+:(\d+):/.exec(log)?.[1])
  const message = log.trim()
  if (!line) return message
  return `${message}\n  ${line} | ${source.split('\n')[line - 1]?.trim() ?? ''}`
}

function attributesOf(
  gl: WebGL2RenderingContext,
  handle: WebGLProgram,
): Map<string, number> {
  const count = gl.getProgramParameter(handle, gl.ACTIVE_ATTRIBUTES) as number
  const names = Array.from(
    { length: count },
    (_, i) => gl.getActiveAttrib(handle, i)!.name,
  )
  return new Map(
    names.map((name) => [name, gl.getAttribLocation(handle, name)]),
  )
}

function uniformsOf(
  gl: WebGL2RenderingContext,
  handle: WebGLProgram,
): Map<string, Uniform> {
  const count = gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS) as number
  const active = Array.from({ length: count }, (_, i) =>
    gl.getActiveUniform(handle, i)!,
  )
  return new Map(
    active.map(({ name, type }) => [
      name.replace(/\[0\]$/, ''), // an array is named by its first element
      { location: gl.getUniformLocation(handle, name)!, type },
    ]),
  )
}

/**
 * A shader's text as WebGL2 compiles it: as written when it starts with
 * `#version`; else after `#version 300 es` and `precision highp float;`,
 * so GLSL ES 3.00 can be written without them, as in a pass. Nothing
 * else is changed: older GLSL (`gl_FragColor`, `texture2D`) isn't read,
 * and a shader that doesn't compile with its words is told what each
 * becomes.
 * A float's precision is highp unless the shader says otherwise. A
 * `#version` further down throws: WebGL2 takes it on the first line only,
 * and the compiler's own message, after the one added, would mislead.
 */
export function withHeader(shader: string): string {
  if (shader.trimStart().startsWith('#version')) return shader
  if (/^\s*#version/m.test(shader))
    throw new Error(
      "cable: #version must be the shader's first line; WebGL2 rejects it after anything else, a comment too",
    )
  return `#version 300 es\nprecision highp float;\n${shader}`
}
