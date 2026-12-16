/** cable's passes, filter chains and pool on a test page: pixels read back from framebuffers. */
import {
  applyFilters,
  borrow,
  cable,
  clear,
  copyToTexture,
  framebuffer,
  giveBack,
  pass,
  pool,
  readPixels,
  texture,
  upscale,
} from './index'

const HEAD = `in vec2 vTextureCoord;
uniform sampler2D uTexture;
out vec4 finalColor;
`

/** Each colour turned to its opposite, alpha kept (premultiplied: alpha − colour). */
const INVERT = `${HEAD}void main() {
  vec4 c = texture(uTexture, vTextureCoord);
  finalColor = vec4(c.a - c.rgb, c.a);
}`

/** Red at full, the rest kept. */
const REDDEN = `${HEAD}void main() {
  vec4 c = texture(uTexture, vTextureCoord);
  finalColor = vec4(1.0, c.g, c.b, 1.0);
}`

/** The input's size, written as colour: what cable sets in `uInputSize`. */
const SIZE = `uniform vec4 uInputSize;
out vec4 finalColor;
void main() { finalColor = vec4(uInputSize.xy / 255.0, 0.0, 1.0); }`

/** Where the pass's area sits in the whole target, and the whole's size, written as colour: `uGlobalFrame`. */
const GLOBAL = `uniform vec4 uGlobalFrame;
out vec4 finalColor;
void main() { finalColor = uGlobalFrame / 255.0; }`

/** The pass before's `uOutputFrame.xy` (red, green), and this one's (blue, alpha), as colour. */
const FRAME = `${HEAD}uniform vec4 uOutputFrame;
void main() {
  vec4 before = texture(uTexture, vTextureCoord);
  finalColor = vec4(before.ba, uOutputFrame.xy / 255.0);
}`

/** One pixel to the right, but never past the area: Pixi's `uInputClamp`. */
const NEXT_CLAMPED = `${HEAD}uniform vec4 uInputSize;
uniform vec4 uInputClamp;
void main() {
  vec2 next = vTextureCoord + vec2(uInputSize.z, 0.0);
  finalColor = texture(uTexture, clamp(next, uInputClamp.xy, uInputClamp.zw));
}`

/** Grey at `uLevel`, a uniform the filter gives every pass. */
const LEVEL = `uniform float uLevel;
out vec4 finalColor;
void main() { finalColor = vec4(vec3(uLevel), 1.0); }`

/** What the filter received, whatever the passes before drew: `uFilterInput`. */
const RECEIVED = `in vec2 vTextureCoord;
uniform sampler2D uFilterInput;
out vec4 finalColor;
void main() { finalColor = texture(uFilterInput, vTextureCoord); }`

/** The input as it is. */
const COPY = `${HEAD}void main() { finalColor = texture(uTexture, vTextureCoord); }`

const life = () => ({ signal: new AbortController().signal })

/** What `run` throws, or null when it doesn't. */
function said(run: () => void): string | null {
  try {
    run()
    return null
  } catch (error) {
    return (error as Error).message
  }
}

function start() {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 4, height: 4 })
  return cable(canvas, life())
}

/** Red then blue, 2×1, nearest. */
function strip(gpu: any) {
  const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255])
  return texture(gpu, new ImageData(data, 2, 1), { scaleMode: 'nearest' })
}

/** A 2×1 framebuffer holding the strip, its top row first as filters read. */
function stripTarget(gpu: any) {
  const target = framebuffer(
    gpu,
    { width: 2, height: 1 },
    { topRowFirst: true },
  )
  pass(gpu, { fragment: COPY, input: strip(gpu), target })
  return target
}

/** The pixels of a framebuffer's bottom row, x by x. */
function row(gpu: any, target: any) {
  const { gl } = gpu
  const out = new Uint8Array(target.texture.width * 4)
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.handle)
  gl.readPixels(0, 0, target.texture.width, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  return Array.from({ length: out.length / 4 }, (_, i) => [
    ...out.slice(i * 4, i * 4 + 4),
  ])
}

/** `filters` from the strip into a new 2×1 target. */
function filteredStrip(filters: any[]) {
  const gpu = start()
  const out = framebuffer(gpu, { width: 2, height: 1 })
  applyFilters(gpu, filters, {
    input: stripTarget(gpu),
    target: out,
    pool: pool(gpu, life()),
  })
  return row(gpu, out)
}

;(window as any).filterTest = {
  inverted() {
    const gpu = start()
    const out = framebuffer(gpu, { width: 2, height: 1 })
    pass(gpu, { fragment: INVERT, input: strip(gpu), target: out })
    return row(gpu, out)
  },
  inputSize() {
    const gpu = start()
    const out = framebuffer(gpu, { width: 1, height: 1 })
    pass(gpu, { fragment: SIZE, input: strip(gpu), target: out })
    return row(gpu, out)[0]
  },
  /** uGlobalFrame as given, through a pass and through applyFilters; a pass's own target when not given. */
  globalFrame() {
    const gpu = start()
    // a fresh target for each: the colour written is see-through, and would mix with the last
    const out = () =>
      framebuffer(gpu, { width: 3, height: 2 }, { topRowFirst: true })
    const input = framebuffer(
      gpu,
      { width: 1, height: 1 },
      { topRowFirst: true },
    )
    const globalFrame = [30, 40, 200, 100] as const
    const first = out()
    pass(gpu, {
      fragment: GLOBAL,
      input: input.texture,
      target: first,
      globalFrame,
    })
    const given = row(gpu, first)[0]
    const second = out()
    pass(gpu, { fragment: GLOBAL, input: input.texture, target: second })
    const own = row(gpu, second)[0]
    const spare = pool(gpu, life())
    const twice = {
      passes: [{ fragment: GLOBAL }, { fragment: GLOBAL }],
      padding: 0,
    }
    const third = out()
    applyFilters(gpu, [twice], {
      ...{ input, target: third, pool: spare },
      ...{ area: { width: 1, height: 1 }, globalFrame },
    })
    return { given, own, filters: row(gpu, third)[0] }
  },
  /** Each pass's `uOutputFrame.xy`, two passes into a target at (3, 2): the earlier's 0, the last's that corner. */
  outputFrame() {
    const gpu = start()
    const made = (width: number, height: number) =>
      framebuffer(gpu, { width, height }, { ...life(), topRowFirst: true })
    const target = made(8, 4)
    const twice = { passes: [{ fragment: FRAME }, { fragment: FRAME }] }
    applyFilters(gpu, [{ ...twice, padding: 0 }], {
      ...{ input: made(1, 1), target, pool: pool(gpu, life()) },
      ...{ area: { width: 1, height: 1 }, at: [3, 2] },
    })
    const rect = { x: 3, y: 2, width: 1, height: 1 }
    return [...readPixels(gpu, { target, rect })]
  },
  /**
   * A 2 × 2 input at 2 real pixels per unit, reddened and added straight
   * onto a blue target at 1, at (4, 2): one pixel of it turns magenta,
   * those beside it stay blue. Pixels 3 to 5 of row 2.
   */
  straightIn() {
    const gpu = start()
    const made = (width: number, height: number) =>
      framebuffer(gpu, { width, height }, { ...life(), topRowFirst: true })
    const target = made(8, 4)
    clear(gpu, [0, 0, 1, 1], { target })
    applyFilters(gpu, [{ passes: [{ fragment: REDDEN }], padding: 0 }], {
      ...{ input: made(2, 2), target, pool: pool(gpu, life()) },
      ...{ area: { width: 2, height: 2 }, resolution: 2 },
      ...{ targetResolution: 1, at: [4, 2], blend: 'add' },
    })
    const row = readPixels(gpu, {
      target,
      rect: { x: 3, y: 2, width: 3, height: 1 },
    })
    return [0, 1, 2].map((i) => [...row.slice(i * 4, i * 4 + 4)])
  },
  /** Reddened, then inverted: in that order, red turns cyan-ish. */
  chained: () =>
    filteredStrip([
      { passes: [{ fragment: REDDEN }] },
      { passes: [{ fragment: INVERT }] },
    ]),
  /** Two passes of one filter run in order too. */
  passes: () =>
    filteredStrip([{ passes: [{ fragment: REDDEN }, { fragment: INVERT }] }]),
  /** A filter's last pass reads what the filter received, after its passes inverted it: the strip again. */
  received: () =>
    filteredStrip([
      {
        passes: [
          { fragment: INVERT },
          { fragment: INVERT },
          { fragment: RECEIVED },
        ],
      },
    ]),
  /** A second filter receives the first one's picture: reddened, not the strip. */
  receivedAfter: () =>
    filteredStrip([
      { passes: [{ fragment: REDDEN }] },
      { passes: [{ fragment: INVERT }, { fragment: RECEIVED }] },
    ]),
  /** No plans: the strip is copied as it is. */
  disabled: () => filteredStrip([]),
  sharedUniforms: () =>
    filteredStrip([
      { passes: [{ fragment: LEVEL }], uniforms: { uLevel: 0.5 } },
    ])[0],
  /** Only the area's pixel is drawn, and reading stops at its edge: red, not the blue past it. */
  clamped() {
    const gpu = start()
    const out = framebuffer(gpu, { width: 2, height: 1 })
    pass(gpu, {
      fragment: NEXT_CLAMPED,
      input: strip(gpu),
      target: out,
      area: { width: 1, height: 1 },
    })
    return row(gpu, out)
  },
  /** Sizes as Pixi lends them, on a 4 × 4 surface: a power of two, or the surface's side when that is smaller and enough. */
  fitted() {
    const gpu = start()
    const spare = pool(gpu, life())
    const sizes = [
      { width: 3, height: 3 },
      { width: 5, height: 2 },
      { width: 1, height: 1 },
    ]
    return sizes.map((size) => {
      const { width, height } = borrow(spare, size).texture
      return [width, height]
    })
  },
  /** When the surface changes size, the framebuffers waiting are freed: a new one is lent. */
  resized() {
    const gpu = start()
    const spare = pool(gpu, life())
    const first = borrow(spare, { width: 2, height: 2 })
    giveBack(spare, first)
    ;(gpu.surface as HTMLCanvasElement).width = 8
    return borrow(spare, { width: 2, height: 2 }) === first
  },
  /** What a pass and applyFilters say given a framebuffer whose rows run bottom up to read, and the textures that say which they are. */
  refusedBottomUp() {
    const gpu = start()
    const upright = framebuffer(
      gpu,
      { width: 2, height: 1 },
      { ...life(), topRowFirst: true },
    )
    const plain = framebuffer(gpu, { width: 2, height: 1 }, life())
    return {
      marks: [
        upright.texture.rowsBottomUp,
        plain.texture.rowsBottomUp,
        strip(gpu).rowsBottomUp,
      ],
      passInput: said(() =>
        pass(gpu, { fragment: INVERT, input: plain.texture, target: upright }),
      ),
      passFilterInput: said(() =>
        pass(gpu, {
          fragment: INVERT,
          input: strip(gpu),
          filterInput: plain.texture,
          target: upright,
        }),
      ),
      applyFiltersInput: said(() =>
        applyFilters(gpu, [], {
          input: plain,
          target: upright,
          pool: pool(gpu, life()),
        }),
      ),
      fine: [
        said(() =>
          pass(gpu, { fragment: INVERT, input: strip(gpu), target: plain }),
        ),
        said(() => pass(gpu, { fragment: INVERT, input: upright.texture })),
      ],
    }
  },
  /**
   * A 1 × 2 picture, red over blue, through a pass into a top-row-first
   * framebuffer, one whose rows run bottom up, and the surface; then a
   * copy of the surface into each kind, and an upscale of a top-row-first
   * one onto the surface: every one read back top row first.
   */
  upright() {
    const gpu = start()
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255])
    const picture = texture(gpu, new ImageData(data, 1, 2), {
      scaleMode: 'nearest',
    })
    const size = { width: 1, height: 2 }
    const column = (target?: any) =>
      Array.from(
        readPixels(gpu, { target, rect: { x: 0, y: 0, ...size } }),
      ).filter((_, i) => i % 4 === 0) // red of each row, top first
    const upright = framebuffer(gpu, size, { ...life(), topRowFirst: true })
    const bottomUp = framebuffer(gpu, size, life())
    pass(gpu, { fragment: COPY, input: picture, target: upright })
    pass(gpu, { fragment: COPY, input: picture, target: bottomUp })
    pass(gpu, { fragment: COPY, input: picture }) // the surface's top-left corner
    const passes = [column(upright), column(bottomUp), column()]
    const copiedUp = framebuffer(gpu, size, { ...life(), topRowFirst: true })
    const copiedDown = framebuffer(gpu, size, life())
    copyToTexture(gpu, {
      rect: { x: 0, y: 0, ...size },
      destination: copiedUp.texture,
    })
    copyToTexture(gpu, {
      rect: { x: 0, y: 0, ...size },
      destination: copiedDown.texture,
    })
    copyToTexture(gpu, {
      source: upright,
      rect: { x: 0, y: 0, ...size },
      destination: copiedDown.texture,
    })
    const copies = [column(copiedUp)]
    copyToTexture(gpu, {
      rect: { x: 0, y: 0, ...size },
      destination: copiedDown.texture,
    })
    copies.push(column(copiedDown))
    upscale(gpu, {
      input: upright.texture,
      area: size,
      rect: { x: 0, y: 0, width: 1, height: 2 },
      filterMode: 'point',
    })
    return { passes, copies, upscaled: column() }
  },
  /**
   * A filter of two passes, the last reading uFilterInput, over the left
   * half (2 × 1) of a 4 × 1 input, red, blue, green, green: its last pass
   * reads a framebuffer lent for that half, and what the filter received
   * at the same points.
   */
  receivedOtherSize() {
    const gpu = start()
    const four = new Uint8ClampedArray([
      ...[255, 0, 0, 255, 0, 0, 255, 255],
      ...[0, 255, 0, 255, 0, 255, 0, 255],
    ])
    const picture = texture(gpu, new ImageData(four, 4, 1), {
      scaleMode: 'nearest',
    })
    const input = framebuffer(
      gpu,
      { width: 4, height: 1 },
      { ...life(), topRowFirst: true, scaleMode: 'nearest' },
    )
    pass(gpu, { fragment: COPY, input: picture, target: input })
    const out = framebuffer(gpu, { width: 2, height: 1 })
    const plan = {
      passes: [{ fragment: INVERT }, { fragment: RECEIVED }],
      padding: 0,
    }
    applyFilters(gpu, [plan], {
      ...{ input, target: out, pool: pool(gpu, life()) },
      area: { width: 2, height: 1 },
    })
    return row(gpu, out)
  },
  /**
   * A filter whose last pass doesn't compile, drawn on three frames: what
   * each says, and how many framebuffers they made between them.
   */
  brokenPassGivesBack() {
    const gpu = start()
    const input = stripTarget(gpu)
    const out = framebuffer(gpu, { width: 2, height: 1 })
    const spare = pool(gpu, life())
    let made = 0
    const create = gpu.gl.createFramebuffer.bind(gpu.gl)
    gpu.gl.createFramebuffer = () => (made++, create())
    const broken = {
      passes: [{ fragment: REDDEN }, { fragment: 'not GLSL' }],
      padding: 0,
    }
    const frames = [0, 1, 2].map(() =>
      said(() =>
        applyFilters(gpu, [broken], { input, target: out, pool: spare }),
      ),
    )
    return {
      compiles: frames.map((message) => !message?.includes("doesn't compile")),
      made,
    }
  },
  /** A pass given a resolution of 0, and a targetResolution that is not a number: what each says. */
  resolutionMistakes() {
    const gpu = start()
    return {
      resolution: said(() =>
        pass(gpu, { fragment: INVERT, input: strip(gpu), resolution: 0 }),
      ),
      targetResolution: said(() =>
        pass(gpu, {
          fragment: INVERT,
          input: strip(gpu),
          targetResolution: NaN,
        }),
      ),
    }
  },
  /** A lent framebuffer given back twice, and one the pool never lent given to it: what each says. */
  giveBackMistakes() {
    const gpu = start()
    const spare = pool(gpu, life())
    const lent = borrow(spare, { width: 2, height: 2 })
    giveBack(spare, lent)
    const own = framebuffer(gpu, { width: 2, height: 2 }, { topRowFirst: true })
    return {
      twice: said(() => giveBack(spare, lent)),
      notLent: said(() => giveBack(spare, own)),
    }
  },
  pooled() {
    const gpu = start()
    const spare = pool(gpu, life())
    const first = borrow(spare, { width: 8, height: 8 })
    giveBack(spare, first)
    const again = borrow(spare, { width: 8, height: 8 })
    const other = borrow(spare, { width: 8, height: 8 })
    return [again === first, other === first]
  },
}
