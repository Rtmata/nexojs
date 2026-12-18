/**
 * cable on a test page, built by Bun as a classic script: each scenario
 * draws and returns what it read back, as plain values.
 */
import {
  buffer,
  cable,
  indices,
  clear,
  contextRestoresOf,
  copyToTexture,
  drawParticles,
  framebuffer,
  particleBuffers,
  pass,
  program,
  readPixels,
  render,
  texture,
  upload,
  type Surface,
} from './index'

const VERTEX = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`

const SOLID = `#version 300 es
precision mediump float;
uniform vec4 u_color;
out vec4 color;
void main() { color = u_color; }`

const SAMPLED = `#version 300 es
precision mediump float;
uniform sampler2D u_image;
in vec2 v_uv;
out vec4 color;
void main() { color = texture(u_image, v_uv); }`

/** A pass's fragment in GLSL ES 1.00, which cable doesn't compile. */
const ES100 = `varying vec2 vTextureCoord;
uniform sampler2D uTexture;
void main() { gl_FragColor = texture2D(uTexture, vTextureCoord); }`

/** Two triangles covering the whole surface. */
const FULL = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1])

function start(width = 4, height = 4) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  return cable(canvas, { signal: new AbortController().signal })
}

/** The pixel at (x, y), counted from the bottom left as WebGL does. */
function pixel(gl: WebGL2RenderingContext, x = 0, y = 0): number[] {
  const out = new Uint8Array(4)
  gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return [...out]
}

function fill(gpu: ReturnType<typeof start>, fragment: string, extra: object) {
  const shader = program(gpu, { vertex: VERTEX, fragment })
  const position = { buffer: buffer(gpu, FULL), size: 2 as const }
  render(gpu, {
    program: shader,
    attributes: { a_position: position },
    vertices: 6,
    ...extra,
  })
}

/**
 * Resolves a task after `surface` fires `type`: the browser allows a
 * restore only once the loss's event is over (Chromium marks it
 * cancelled after its listeners have run).
 */
const fired = (surface: Surface, type: string) =>
  new Promise((done) =>
    surface.addEventListener(type, () => setTimeout(done), { once: true }),
  )

/**
 * A texture drawn through a program and a buffer, and a framebuffer
 * cleared green, on `surface`; then the context lost (frames drawn and
 * things made meanwhile, inside console markers) and given back.
 */
async function lostAndBack(surface: Surface) {
  const calls = { lost: 0, restored: 0 }
  const gpu = cable(surface, {
    signal: new AbortController().signal,
    onContextLost: () => calls.lost++,
    onContextRestored: () => calls.restored++,
  })
  const shader = program(gpu, { vertex: VERTEX, fragment: SAMPLED })
  const position = { buffer: buffer(gpu, FULL), size: 2 as const }
  const blue = new ImageData(new Uint8ClampedArray([0, 0, 255, 255]), 1, 1)
  const image = texture(gpu, blue)
  const layer = framebuffer(gpu, { width: 4, height: 4 })
  clear(gpu, [0, 1, 0, 1], { target: layer })
  const drawn = (sampled = shader) => {
    clear(gpu, [0, 0, 0, 1])
    render(gpu, {
      program: sampled,
      attributes: { a_position: position },
      samplers: { u_image: image },
      vertices: 6,
    })
    return [...readPixels(gpu, { rect: { x: 1, y: 1, width: 1, height: 1 } })]
  }
  const before = drawn()
  const lose = gpu.gl.getExtension('WEBGL_lose_context')!
  lose.loseContext()
  await fired(surface, 'webglcontextlost')
  console.info('lost: start')
  const whileLost = caught(() => {
    for (let frame = 0; frame < 10; frame++) drawn()
    readPixels(gpu, { target: layer })
  })
  const madeWhileLost = program(gpu, { vertex: VERTEX, fragment: SAMPLED })
  console.info('lost: end')
  lose.restoreContext()
  await fired(surface, 'webglcontextrestored')
  return {
    before,
    whileLost,
    after: drawn(),
    madeWhileLost: drawn(madeWhileLost),
    layerAfter: [
      ...readPixels(gpu, {
        target: layer,
        rect: { x: 0, y: 0, width: 1, height: 1 },
      }),
    ],
    calls,
  }
}

/**
 * A program, a buffer, two textures and a framebuffer, each freed by one
 * signal of their own; the context lost and given back; then one texture
 * drawn (so remade, with the program and the buffer) and all freed,
 * inside console markers. The other texture and the framebuffer still
 * hold the lost context's handles.
 */
async function freedAfterLoss() {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 4, height: 4 })
  const gpu = cable(canvas, { signal: new AbortController().signal })
  const own = new AbortController()
  const { signal } = own
  const shader = program(gpu, { vertex: VERTEX, fragment: SAMPLED }, { signal })
  const position = { buffer: buffer(gpu, FULL, { signal }), size: 2 as const }
  const blue = new ImageData(new Uint8ClampedArray([0, 0, 255, 255]), 1, 1)
  const drawn = texture(gpu, blue, { signal })
  texture(gpu, blue, { signal })
  framebuffer(gpu, { width: 4, height: 4 }, { signal })
  const lose = gpu.gl.getExtension('WEBGL_lose_context')!
  lose.loseContext()
  await fired(canvas, 'webglcontextlost')
  lose.restoreContext()
  await fired(canvas, 'webglcontextrestored')
  render(gpu, {
    program: shader,
    attributes: { a_position: position },
    samplers: { u_image: drawn },
    vertices: 6,
  })
  const remade = gpu.gl.isTexture(drawn.handle)
  console.info('freeing: start')
  own.abort()
  console.info('freeing: end')
  return { remade, remadeFreed: !gpu.gl.isTexture(drawn.handle) }
}

/** A pass's shader that paints its input's opposite colour. */
const INVERT = `in vec2 vTextureCoord;
uniform sampler2D uTexture;
out vec4 finalColor;
void main() {
  vec4 c = texture(uTexture, vTextureCoord);
  finalColor = vec4(c.a - c.rgb, c.a);
}`

/**
 * Two gpus, each with a texture given new pixels and a pass drawn from
 * it; then the first one's context lost and given back, and its pass
 * drawn again. What each gpu keeps is its own.
 */
async function twoGpus() {
  const blue = new ImageData(new Uint8ClampedArray([0, 0, 255, 255]), 1, 1)
  const make = () => {
    const canvas = Object.assign(document.createElement('canvas'), {
      width: 1,
      height: 1,
    })
    const gpu = cable(canvas, { signal: new AbortController().signal })
    const image = texture(gpu, { width: 1, height: 1 })
    upload(gpu, image, blue)
    const shown = () => {
      clear(gpu, [0, 0, 0, 1])
      pass(gpu, { fragment: INVERT, input: image })
      return [...readPixels(gpu)]
    }
    return { canvas, gpu, image, shown }
  }
  const [a, b] = [make(), make()]
  const [drawnA] = [a.shown(), b.shown()]
  const [ofA, ofB] = [a.gpu.kept, b.gpu.kept]
  const [programA] = ofA.passPrograms.values()
  const [programB] = ofB.passPrograms.values()
  const apart = {
    programs: programA !== undefined && programA !== programB,
    quads: ofA.passQuad !== null && ofA.passQuad !== ofB.passQuad,
    sources:
      ofA.textureSources.get(a.image) === blue &&
      !ofB.textureSources.has(a.image),
    remakes: ofA.remakes.has(a.image) && !ofB.remakes.has(a.image),
  }
  const lose = a.gpu.gl.getExtension('WEBGL_lose_context')!
  lose.loseContext()
  await fired(a.canvas, 'webglcontextlost')
  lose.restoreContext()
  await fired(a.canvas, 'webglcontextrestored')
  return {
    fields: Object.keys(a.gpu),
    apart,
    restores: [contextRestoresOf(a.gpu), contextRestoresOf(b.gpu)],
    drawnA,
    afterA: a.shown(),
    afterB: b.shown(),
  }
}

const scenarios = {
  /** A texture or framebuffer past the GPU's most pixels on a side throws, and makes nothing. */
  tooLarge: () => {
    const gpu = start()
    const { gl } = gpu
    const most = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    let made = 0
    const create = gl.createTexture.bind(gl)
    gl.createTexture = () => (made++, create())
    const wide = caught(() => texture(gpu, { width: most + 1, height: 1 }))
    const tall = caught(() => framebuffer(gpu, { width: 1, height: most + 1 }))
    const edge = caught(() => texture(gpu, { width: most, height: 1 }))
    return { most, wide, tall, edge, made, glError: gl.getError() }
  },

  twoGpus,
  lostAndBack: () => {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 4, height: 4 })
    return lostAndBack(canvas)
  },
  lostAndBackOffscreen: () => lostAndBack(new OffscreenCanvas(4, 4)),
  freedAfterLoss,
  cleared() {
    const gpu = start()
    clear(gpu, [1, 0, 0, 1])
    return pixel(gpu.gl)
  },
  /** Every form of a colour, and a half-transparent one premultiplied by clear itself. */
  clearedAnyColor() {
    const gpu = start()
    const read = (color: Parameters<typeof clear>[1]) => {
      clear(gpu, color)
      return pixel(gpu.gl)
    }
    return {
      css: read('#1099bb'),
      number: read(0x1099bb),
      threeNumbers: read([0x10 / 255, 0x99 / 255, 0xbb / 255]),
      halfRed: read([1, 0, 0, 0.5]),
      notAColor: caught(() => clear(gpu, 'not a colour')),
    }
  },
  solid() {
    const gpu = start()
    fill(gpu, SOLID, { uniforms: { u_color: [0, 0, 1, 1] } })
    return pixel(gpu.gl, 2, 2)
  },
  /**
   * The surface covered by four corners and six indices, by shaders
   * written without `#version` or precision; and green drawn over blue
   * with `blend: 'add'`: the pixel each leaves, and whether render left
   * any attribute array turned on.
   */
  indexedAndHeaderless() {
    const gpu = start()
    const bare = program(gpu, {
      vertex:
        'in vec2 a_position; void main() { gl_Position = vec4(a_position, 0.0, 1.0); }',
      fragment:
        'uniform vec4 u_color; out vec4 color; void main() { color = u_color; }',
    })
    const corners = buffer(gpu, new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]))
    const square = indices(gpu, new Uint32Array([0, 1, 2, 0, 2, 3]))
    const draw = (color: number[], extra: object = {}) =>
      render(gpu, {
        program: bare,
        attributes: { a_position: { buffer: corners, size: 2 } },
        uniforms: { u_color: color },
        indices: square,
        vertices: 6,
        ...extra,
      })
    draw([0, 0, 1, 1])
    const indexed = pixel(gpu.gl, 3, 3)
    draw([0, 1, 0, 1], { blend: 'add' })
    const added = pixel(gpu.gl, 0, 0)
    const { gl } = gpu
    gl.bindVertexArray(null)
    const location = bare.attributes.get('a_position')!
    const left = gl.getVertexAttrib(location, gl.VERTEX_ATTRIB_ARRAY_ENABLED)
    const tooFew = (() => {
      try {
        draw([1, 1, 1, 1], { vertices: 9 })
        return null
      } catch (error) {
        return (error as Error).message
      }
    })()
    return { indexed, added, left, tooFew }
  },
  /**
   * One square a pixel wide, drawn twice in one call on a 4×1 surface,
   * moved by an attribute read once per instance: by its vertices first,
   * then by indices after `upload` sent new offsets into the same
   * buffer. The pixels each leaves (red where drawn), and the divisor
   * render left on the attribute.
   */
  instanced() {
    const gpu = start(4, 1)
    const { gl } = gpu
    const copies = program(gpu, {
      vertex:
        'in vec2 a_corner; in float a_offset; void main() { gl_Position = vec4(a_corner.x + a_offset, a_corner.y, 0.0, 1.0); }',
      fragment: 'out vec4 color; void main() { color = vec4(1, 0, 0, 1); }',
    })
    // half a pixel each way: a pixel is 0.5 wide in clip space on 4 columns
    const corners = [-0.25, -1, 0.25, -1, 0.25, 1, -0.25, 1]
    const triangles = buffer(
      gpu,
      new Float32Array(
        [0, 1, 2, 0, 2, 3].flatMap((i) => corners.slice(i * 2, i * 2 + 2)),
      ),
    )
    const square = buffer(gpu, new Float32Array(corners))
    const offsets = buffer(gpu, new Float32Array([-0.75, 0.25])) // the centres of columns 0 and 2
    const row = () => [0, 1, 2, 3].map((x) => pixel(gl, x)[0])
    render(gpu, {
      program: copies,
      attributes: {
        a_corner: { buffer: triangles, size: 2 },
        a_offset: { buffer: offsets, size: 1, instance: true },
      },
      vertices: 6,
      instances: 2,
    })
    const drawn = row()
    clear(gpu, [0, 0, 0, 0])
    offsets.data.set([-0.25, 0.75]) // columns 1 and 3
    upload(gpu, offsets)
    render(gpu, {
      program: copies,
      attributes: {
        a_corner: { buffer: square, size: 2 },
        a_offset: { buffer: offsets, size: 1, instance: true },
      },
      indices: indices(gpu, new Uint32Array([0, 1, 2, 0, 2, 3])),
      vertices: 6,
      instances: 2,
    })
    const uploaded = row()
    gl.bindVertexArray(null)
    const location = copies.attributes.get('a_offset')!
    const divisor = gl.getVertexAttrib(location, gl.VERTEX_ATTRIB_ARRAY_DIVISOR)
    return { drawn, uploaded, divisor }
  },
  /** A shader whose `#version` comes after a comment: what program throws. */
  lateVersion() {
    const gpu = start()
    return caught(() =>
      program(gpu, {
        vertex:
          '// a comment first\n#version 300 es\nin vec2 a_position; void main() { gl_Position = vec4(a_position, 0.0, 1.0); }',
        fragment: 'out vec4 color; void main() { color = vec4(1); }',
      }),
    )
  },
  /** A 2×1 texture, black then white, stretched over 4 pixels: nearest keeps the edge hard. */
  sharp() {
    const gpu = start(4, 1)
    const data = new ImageData(
      new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]),
      2,
      1,
    )
    const image = texture(gpu, data, { scaleMode: 'nearest' })
    fill(gpu, SAMPLED, { samplers: { u_image: image } })
    return [0, 1, 2, 3].map((x) => pixel(gpu.gl, x, 0)[0])
  },
  /** A texture's resolution as made, 1 by default and a framebuffer's; one not above 0 is refused. */
  resolutions() {
    const gpu = start(1, 1)
    const data = new ImageData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1)
    const refused = [0, -1, NaN].map((resolution) => {
      try {
        texture(gpu, data, { resolution })
        return 'made'
      } catch (error) {
        return (error as Error).message
      }
    })
    return {
      made: texture(gpu, data).resolution,
      half: texture(gpu, data, { resolution: 0.5 }).resolution,
      framebuffer: framebuffer(gpu, { width: 1, height: 1 }).texture.resolution,
      refused,
    }
  },
  /** A framebuffer's wrap, as a texture's: kept on its texture and set on the GPU. */
  framebufferWraps() {
    const gpu = start(1, 1)
    const { gl } = gpu
    const wrapOf = (fb: ReturnType<typeof framebuffer>) => {
      gl.bindTexture(gl.TEXTURE_2D, fb.texture.handle)
      const names = new Map([
        [gl.CLAMP_TO_EDGE, 'clamp'],
        [gl.REPEAT, 'repeat'],
        [gl.MIRRORED_REPEAT, 'mirror'],
      ])
      return [
        fb.texture.wrapS,
        fb.texture.wrapT,
        names.get(gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S)),
        names.get(gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T)),
      ]
    }
    const size = { width: 4, height: 4 }
    return {
      plain: wrapOf(framebuffer(gpu, size)),
      repeat: wrapOf(framebuffer(gpu, size, { wrap: 'repeat' })),
      apart: wrapOf(
        framebuffer(gpu, size, { wrapS: 'repeat', wrapT: 'mirror' }),
      ),
    }
  },
  /** Half-transparent red over black: premultiplied, it's half red, no dark fringe or overshoot. */
  premultiplied() {
    const gpu = start(1, 1)
    clear(gpu, [0, 0, 0, 1])
    const data = new ImageData(new Uint8ClampedArray([255, 0, 0, 128]), 1, 1)
    fill(gpu, SAMPLED, { samplers: { u_image: texture(gpu, data) } })
    return pixel(gpu.gl)
  },
  /** Green drawn into a framebuffer, then the framebuffer drawn onto the surface. */
  throughFramebuffer() {
    const gpu = start()
    const pass = framebuffer(gpu, { width: 4, height: 4 })
    clear(gpu, [0, 1, 0, 1], { target: pass })
    clear(gpu, [0, 0, 0, 1])
    fill(gpu, SAMPLED, { samplers: { u_image: pass.texture } })
    return pixel(gpu.gl, 1, 1)
  },
  /** A 64×64 one-pixel checker drawn into 4×4: with mipmaps an even grey, without them black or white. */
  shrunk() {
    const draw = (mipmaps: boolean) => {
      const gpu = start()
      const data = new Uint8ClampedArray(64 * 64 * 4)
      for (let i = 0; i < 64 * 64; i++) {
        const on = ((i % 64) + Math.floor(i / 64)) % 2 ? 255 : 0
        data.set([on, on, on, 255], i * 4)
      }
      const image = texture(gpu, new ImageData(data, 64, 64), {
        mipmaps,
        scaleMode: 'nearest',
      })
      fill(gpu, SAMPLED, { samplers: { u_image: image } })
      return pixel(gpu.gl, 1, 1)[0]!
    }
    return { mipmapped: draw(true), plain: draw(false) }
  },
  offscreen() {
    const gpu = cable(new OffscreenCanvas(2, 2), {
      signal: new AbortController().signal,
    })
    clear(gpu, [1, 1, 0, 1])
    return pixel(gpu.gl)
  },
  shaderError() {
    return caught(() =>
      program(start(), {
        vertex: VERTEX,
        fragment: SOLID.replace('uniform vec4', 'uniform vec9'),
      }),
    )
  },
  /** A fragment in GLSL ES 1.00, as older Pixi filters are written: what compiling it says. */
  es100() {
    const gpu = start()
    const input = framebuffer(
      gpu,
      { width: 1, height: 1 },
      { topRowFirst: true },
    )
    return caught(() => pass(gpu, { fragment: ES100, input: input.texture }))
  },
  /**
   * The same fragment first drawn while the context is lost, where
   * nothing compiles and nothing is drawn; then two frames after it is
   * back: what each says.
   */
  async es100AfterLoss() {
    const canvas = document.createElement('canvas')
    const gpu = cable(canvas, { signal: new AbortController().signal })
    const input = framebuffer(
      gpu,
      { width: 1, height: 1 },
      { topRowFirst: true },
    )
    const drawn = () =>
      caught(() => pass(gpu, { fragment: ES100, input: input.texture }))
    const lose = gpu.gl.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await fired(canvas, 'webglcontextlost')
    const whileLost = drawn()
    lose.restoreContext()
    await fired(canvas, 'webglcontextrestored')
    return { whileLost, frames: [drawn(), drawn()] }
  },
  /**
   * A program of one's own with that fragment, made while the context is
   * lost; then drawn on two frames after it is back: what each says.
   */
  async ownProgramAfterLoss() {
    const canvas = document.createElement('canvas')
    const gpu = cable(canvas, { signal: new AbortController().signal })
    const lose = gpu.gl.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await fired(canvas, 'webglcontextlost')
    const shader = program(gpu, { vertex: VERTEX, fragment: ES100 })
    lose.restoreContext()
    await fired(canvas, 'webglcontextrestored')
    const position = { buffer: buffer(gpu, FULL), size: 2 as const }
    const drawn = () =>
      caught(() =>
        render(gpu, {
          program: shader,
          attributes: { a_position: position },
          vertices: 6,
        }),
      )
    return [drawn(), drawn()]
  },
  unknownInput() {
    return caught(() =>
      fill(start(), SOLID, { uniforms: { u_colour: [1, 0, 0, 1] } }),
    )
  },
  noWebgl2() {
    const canvas = document.createElement('canvas')
    canvas.getContext('2d')
    return caught(() => cable(canvas, { signal: new AbortController().signal }))
  },
  /**
   * A canvas that refuses its first ask for a context, firing the
   * browser's reason as Chromium does while its GPU process settles:
   * how many times cable asked, and what the context it got draws.
   */
  refusedOnce() {
    const canvas = document.createElement('canvas')
    const asked = refusing(canvas, 1)
    let drawn: number[] = []
    const message = caught(() => {
      const gpu = cable(canvas, { signal: new AbortController().signal })
      clear(gpu, [1, 0, 0, 1])
      drawn = pixel(gpu.gl)
    })
    return { asked: asked.count, message, drawn }
  },
  /** A canvas that refuses every ask, firing its reason each time: how many times cable asked, and what it threw. */
  alwaysRefused() {
    const canvas = document.createElement('canvas')
    const asked = refusing(canvas, Infinity)
    const message = caught(() =>
      cable(canvas, { signal: new AbortController().signal }),
    )
    return { asked: asked.count, message }
  },
  /** A program freed by its own signal while the context lives on. */
  freed() {
    const gpu = start()
    const own = new AbortController()
    const shader = program(
      gpu,
      { vertex: VERTEX, fragment: SOLID },
      { signal: own.signal },
    )
    const before = gpu.gl.isProgram(shader.handle)
    own.abort()
    return [before, gpu.gl.isProgram(shader.handle)]
  },
  /**
   * A texture freed by its own signal, then drawn with, given new pixels,
   * copied into and read by a pass: each throws. A texture freed while
   * the context was lost, drawn after it is back: throws too, instead of
   * remaking it. One made before the loss and kept draws as before.
   */
  async drawnFreed() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 4, height: 4 })
    const gpu = cable(canvas, { signal: new AbortController().signal })
    const shader = program(gpu, { vertex: VERTEX, fragment: SAMPLED })
    const position = { buffer: buffer(gpu, FULL), size: 2 as const }
    const blue = new ImageData(new Uint8ClampedArray([0, 0, 255, 255]), 1, 1)
    const drawnWith = (image: ReturnType<typeof texture>) => () =>
      render(gpu, {
        program: shader,
        attributes: { a_position: position },
        samplers: { u_image: image },
        vertices: 6,
      })
    const own = new AbortController()
    const freed = texture(gpu, blue, { signal: own.signal })
    own.abort()
    const thrown = {
      render: caught(drawnWith(freed)),
      upload: caught(() => upload(gpu, freed, blue)),
      copy: caught(() =>
        copyToTexture(gpu, {
          rect: { x: 0, y: 0, width: 1, height: 1 },
          destination: freed,
        }),
      ),
      pass: caught(() => pass(gpu, { fragment: INVERT, input: freed })),
    }
    const kept = texture(gpu, blue)
    const whileLost = new AbortController()
    const freedWhileLost = texture(gpu, blue, { signal: whileLost.signal })
    const lose = gpu.gl.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await fired(canvas, 'webglcontextlost')
    whileLost.abort()
    lose.restoreContext()
    await fired(canvas, 'webglcontextrestored')
    const afterLoss = caught(drawnWith(freedWhileLost))
    clear(gpu, [0, 0, 0, 1])
    drawnWith(kept)()
    const corner = { rect: { x: 1, y: 1, width: 1, height: 1 } }
    return { thrown, afterLoss, keptDrawn: [...readPixels(gpu, corner)] }
  },
  /**
   * A buffer and a texture made with a signal that had already aborted:
   * each throws, and what it had made on the GPU is deleted at once (the
   * abort it would wait for has already happened).
   */
  madeWithAbortedSignal() {
    const gpu = start()
    const { gl } = gpu
    const made: WebGLBuffer[] = []
    const createBuffer = gl.createBuffer.bind(gl)
    gl.createBuffer = () => {
      const handle = createBuffer()
      made.push(handle)
      return handle
    }
    const madeTextures: WebGLTexture[] = []
    const createTexture = gl.createTexture.bind(gl)
    gl.createTexture = () => {
      const handle = createTexture()
      madeTextures.push(handle)
      return handle
    }
    const signal = AbortSignal.abort()
    const thrown = {
      buffer: caught(() => buffer(gpu, new Float32Array([0, 0]), { signal })),
      texture: caught(() => texture(gpu, { width: 1, height: 1 }, { signal })),
    }
    return {
      thrown,
      bufferDeleted: made.length === 1 && !gl.isBuffer(made[0]!),
      textureDeleted:
        madeTextures.length === 1 && !gl.isTexture(madeTextures[0]!),
    }
  },
  /** A cable on a canvas whose earlier cable ended: what the second says. */
  reusedCanvas() {
    const canvas = document.createElement('canvas')
    const first = new AbortController()
    cable(canvas, { signal: first.signal })
    first.abort()
    return caught(() => cable(canvas, { signal: new AbortController().signal }))
  },
  /**
   * One particle, red, scaled 2 at (1, 1), drawn the first time with only
   * x and y asked to be copied: the pixels it covers and one beside it.
   */
  particlesFirstDraw() {
    const gpu = start()
    const white = texture(
      gpu,
      new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1),
    )
    const room = particleBuffers(gpu, { capacity: 1 })
    const floats = (value: number) => new Float32Array([value])
    const columns = {
      ...{ x: floats(1), y: floats(1), rotation: floats(0) },
      ...{ scaleX: floats(2), scaleY: floats(2) },
      ...{ anchorX: floats(0), anchorY: floats(0), alpha: floats(1) },
      ...{ tint: new Uint32Array([0xff0000]), frame: new Uint32Array([0]) },
    }
    clear(gpu, [0, 0, 0, 1])
    drawParticles(room, white, {
      ...{ columns, count: 1, upload: ['x', 'y'] },
      ...{ frames: [[0, 0, 1, 1]], matrix: [1, 0, 0, 1, 0, 0] },
    })
    const at = (x: number, y: number) => [
      ...readPixels(gpu, { rect: { x, y, width: 1, height: 1 } }),
    ]
    return { covered: [at(1, 1), at(2, 2)], beside: at(3, 3) }
  },
  /**
   * The size a texture takes from an <img> drawn on the page at half its
   * 2 × 2 pixels, from a <video> with a width and height but no frame
   * yet, and from a canvas's measured box (a size alone, as
   * `{ width, height }` is): each one's, or what making it threw.
   */
  async sourceSizes() {
    const gpu = start()
    const sized = (make: () => { width: number; height: number }) => {
      try {
        const { width, height } = make()
        return [width, height]
      } catch (error) {
        return (error as Error).message
      }
    }
    const picture = document.createElement('canvas')
    Object.assign(picture, { width: 2, height: 2 })
    const image = new Image()
    image.src = picture.toDataURL()
    image.style.width = '1px'
    document.body.append(image)
    await image.decode()
    const video = document.createElement('video')
    Object.assign(video, { width: 640, height: 480 })
    const box = document.createElement('canvas')
    box.style.cssText = 'display:block;width:3px;height:2px'
    document.body.append(box)
    return {
      image: sized(() => texture(gpu, image)),
      video: sized(() => texture(gpu, video)),
      box: sized(() => texture(gpu, box.getBoundingClientRect())),
    }
  },
  /** A red canvas made in another document (an iframe's), drawn over the surface as a texture: the pixel it leaves. */
  fromAnotherDocument() {
    const gpu = start()
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const red = frame.contentDocument!.createElement('canvas')
    Object.assign(red, { width: 1, height: 1 })
    const context = red.getContext('2d')!
    context.fillStyle = 'red'
    context.fillRect(0, 0, 1, 1)
    fill(gpu, SAMPLED, { samplers: { u_image: texture(gpu, red) } })
    frame.remove()
    return pixel(gpu.gl, 2, 2)
  },
  /**
   * Two draws that throw after they started setting the GPU up: one with
   * an attribute read per instance and a uniform's name mistyped, one
   * writing a mask with fewer indices than it reads. What each says, and
   * the pixel a plain draw and a clear give after each.
   */
  renderLeavesNoState() {
    const gpu = start()
    const shader = program(gpu, { vertex: VERTEX, fragment: SOLID })
    const position = { buffer: buffer(gpu, FULL), size: 2 as const }
    const red = { u_color: [1, 0, 0, 1] }
    const typo = caught(() =>
      render(gpu, {
        program: shader,
        attributes: { a_position: { ...position, instance: true } },
        uniforms: { u_colour: [1, 0, 0, 1] },
        vertices: 6,
      }),
    )
    clear(gpu, [0, 0, 0, 1])
    render(gpu, {
      program: shader,
      attributes: { a_position: position },
      uniforms: red,
      vertices: 6,
    })
    const afterTypo = pixel(gpu.gl, 1, 1)
    const fewIndices = caught(() =>
      render(gpu, {
        program: shader,
        attributes: { a_position: position },
        uniforms: red,
        indices: indices(gpu, new Uint32Array([0, 1, 2])),
        vertices: 6,
        stencil: { mode: 'increment', level: 0 },
      }),
    )
    clear(gpu, [0, 0, 1, 1])
    return { typo, afterTypo, fewIndices, afterIndices: pixel(gpu.gl, 1, 1) }
  },
  /**
   * cable given a signal that had already aborted: it throws, with the
   * signal's reason as the cause, before asking the canvas for a context,
   * so the canvas is left as it was (it still gives another kind).
   */
  startedWithAbortedSignal() {
    const canvas = document.createElement('canvas')
    const reason = new Error('the scene closed')
    let cause: unknown
    let message = 'no error'
    try {
      cable(canvas, { signal: AbortSignal.abort(reason) })
    } catch (error) {
      message = (error as Error).message
      cause = (error as Error).cause
    }
    return {
      message,
      causeIsReason: cause === reason,
      canvasUntouched: canvas.getContext('2d') !== null,
    }
  },
}

/**
 * Makes `canvas` give no context to its first `times` asks, each firing
 * `webglcontextcreationerror` with a reason, as Chromium does; the asks
 * after get the real one. `count` is how many times it was asked.
 */
function refusing(canvas: HTMLCanvasElement, times: number) {
  const asked = { count: 0 }
  const real = canvas.getContext.bind(canvas) as (...args: unknown[]) => unknown
  Object.assign(canvas, {
    getContext(...args: unknown[]) {
      asked.count++
      if (asked.count > times) return real(...args)
      const statusMessage = 'the GPU process is still starting'
      canvas.dispatchEvent(
        new WebGLContextEvent('webglcontextcreationerror', { statusMessage }),
      )
      return null
    },
  })
  return asked
}

function caught(fn: () => unknown): string {
  try {
    fn()
    return 'no error'
  } catch (error) {
    return (error as Error).message
  }
}

;(window as any).cableTest = scenarios
