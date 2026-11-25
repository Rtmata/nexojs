/** island's scenes drawn with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, readPixels, texture } from '../cable/index'
import {
  addParticle,
  bitmapFont,
  bitmapText,
  draw,
  generateTexture,
  group,
  nineSlice,
  particles,
  renderer,
  sprite,
  text,
  tiling,
} from './index'
import { add } from '../line/index'

function start() {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 20, height: 20 })
  const gpu = cable.cable(canvas, { signal: new AbortController().signal })
  clear(gpu, [0, 0, 0, 1])
  return {
    gpu,
    view: renderer(gpu, {
      signal: new AbortController().signal,
      backend: cable,
    }),
  }
}

function pixel(gl: WebGL2RenderingContext, x: number, y: number) {
  const out = new Uint8Array(4)
  gl.readPixels(x, 19 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return [...out]
}

const life = { signal: new AbortController().signal }
const solid = (gpu: any, rgba: number[]) =>
  texture(gpu, new ImageData(new Uint8ClampedArray(rgba), 1, 1))

;(window as any).drawTest = {
  /**
   * A 2 × 2 picture, red and green over blue and white, as a frame
   * turned each way the test reads, drawn over the whole canvas: by turn,
   * the middle of each quarter (top-left, top-right, bottom-left,
   * bottom-right) and of each edge (top, right, bottom, left).
   */
  turnedFrames() {
    const { gpu, view } = start()
    const four = new Uint8ClampedArray([
      ...[255, 0, 0, 255, 0, 255, 0, 255],
      ...[0, 0, 255, 255, 255, 255, 255, 255],
    ])
    const picture = texture(gpu, new ImageData(four, 2, 2), {
      scaleMode: 'nearest',
    })
    const at = (points: number[][]) =>
      points.map(([x, y]) => pixel(gpu.gl, x!, y!))
    const shown: Record<number, unknown> = {}
    for (const turn of [0, 2, 4, 6, 8, 12, 1]) {
      const frame = [0, 0, 2, 2, 0, 0, 2, 2, turn] as const
      draw(view, sprite(picture, { frame, scaleX: 10, scaleY: 10 }))
      shown[turn] = {
        quarters: at([
          [5, 5],
          [15, 5],
          [5, 15],
          [15, 15],
        ]),
        edges: at([
          [10, 2],
          [17, 10],
          [10, 17],
          [2, 10],
        ]),
      }
    }
    return shown
  },
  /**
   * A 2 × 2 red texture at resolution 0.5, as its full-size twin's 4 × 4:
   * a sprite in the corner and a particle at x 10. Read inside and just
   * past each one's edge.
   */
  halfResolution() {
    const { gpu, view } = start()
    const red = new Uint8ClampedArray(16).map((_, i) =>
      i % 4 === 1 || i % 4 === 2 ? 0 : 255,
    )
    const half = texture(gpu, new ImageData(red, 2, 2), {
      scaleMode: 'nearest',
      resolution: 0.5,
    })
    const stage = group()
    add(stage, sprite(half), life)
    const sparks = particles(half, { capacity: 1, x: 10 })
    addParticle(sparks, {})
    add(stage, sparks, life)
    draw(view, stage)
    const at = (points: number[][]) =>
      points.map(([x, y]) => pixel(gpu.gl, x!, y!))
    return {
      sprite: at([
        [3, 3],
        [4, 3],
        [3, 4],
      ]),
      particle: at([
        [13, 3],
        [14, 3],
        [13, 4],
      ]),
    }
  },
  /**
   * A yellow group (red and green), with in it, each in a 4-pixel column:
   * a white sprite, white text and white bitmap text (a full block),
   * a cyan particle (green and blue). Read at the middle of each column,
   * and the first pixel of a texture generated from a magenta-tinted white sprite.
   */
  tinted() {
    const { gpu, view } = start()
    const stage = group({ tint: 'yellow' })
    const white = solid(gpu, [255, 255, 255, 255])
    add(stage, sprite(white, { width: 4, height: 20 }), life)
    const block = '\u2588'
    const big = { fontSize: 40, fill: 'white', y: -10 } as const
    add(stage, text(block, { ...big, x: 4 }), life)
    const font = bitmapFont({
      fontFamily: 'sans-serif',
      characters: block,
      ...life,
    })
    add(
      stage,
      bitmapText(font, block, { fontSize: 40, x: 8, y: -10, fill: 'white' }),
      life,
    )
    const sparks = particles(white, { capacity: 1, x: 12 })
    addParticle(sparks, { tint: 0x00ffff, scaleX: 4, scaleY: 20 })
    add(stage, sparks, life)
    draw(view, stage)
    const columns = [2, 6, 10, 14].map((x) => pixel(gpu.gl, x, 10))
    const made = generateTexture(
      view,
      sprite(white, { width: 1, height: 1, tint: 0xff00ff }),
      life,
    )
    return {
      columns,
      generated: [
        ...readPixels(gpu, {
          target: made,
          rect: { x: 0, y: 0, width: 1, height: 1 },
        }),
      ],
    }
  },
  /** A 4×4 red sprite at (2, 2) inside a group moved by (10, 0). */
  placed() {
    const { gpu, view } = start()
    const stage = group()
    const moved = group({ x: 10 })
    add(stage, moved, life)
    add(
      moved,
      sprite(solid(gpu, [255, 0, 0, 255]), { x: 2, y: 2, width: 4, height: 4 }),
      life,
    )
    draw(view, stage)
    return { inside: pixel(gpu.gl, 13, 3), left: pixel(gpu.gl, 3, 3) }
  },
  /** Blue added first with zIndex 1 stays over red added after. */
  order() {
    const { gpu, view } = start()
    const stage = group()
    add(
      stage,
      sprite(solid(gpu, [0, 0, 255, 255]), {
        width: 20,
        height: 20,
        zIndex: 1,
      }),
      life,
    )
    add(
      stage,
      sprite(solid(gpu, [255, 0, 0, 255]), { width: 20, height: 20 }),
      life,
    )
    draw(view, stage)
    return pixel(gpu.gl, 10, 10)
  },
  /** Half alpha on the group, half on the sprite: a quarter of white over black. */
  alpha() {
    const { gpu, view } = start()
    const stage = group({ alpha: 0.5 })
    add(
      stage,
      sprite(solid(gpu, [255, 255, 255, 255]), {
        width: 20,
        height: 20,
        alpha: 0.5,
      }),
      life,
    )
    draw(view, stage)
    return pixel(gpu.gl, 10, 10)
  },
  /** A hidden group draws nothing in it. */
  hidden() {
    const { gpu, view } = start()
    const stage = group({ visible: false })
    add(
      stage,
      sprite(solid(gpu, [255, 0, 0, 255]), { width: 20, height: 20 }),
      life,
    )
    draw(view, stage)
    return pixel(gpu.gl, 10, 10)
  },
  /** A tall sprite turned a quarter around its centre becomes wide. */
  turned() {
    const { gpu, view } = start()
    const stage = group()
    add(
      stage,
      sprite(solid(gpu, [0, 255, 0, 255]), {
        x: 10,
        y: 10,
        width: 2,
        height: 16,
        anchor: [0.5, 0.5],
        rotation: Math.PI / 2,
      }),
      life,
    )
    draw(view, stage)
    return { wide: pixel(gpu.gl, 3, 10), tallGone: pixel(gpu.gl, 10, 3) }
  },
  /** A group turned a quarter around its origin: its strip stands up there, not at the group's corner. */
  aroundOrigin() {
    const { gpu, view } = start()
    const fleet = group({ x: 2, y: 2, originX: 4, originY: 1 })
    fleet.rotation = Math.PI / 2
    add(
      fleet,
      sprite(solid(gpu, [0, 255, 0, 255]), { width: 8, height: 2 }),
      life,
    )
    const stage = group()
    add(stage, fleet, life)
    draw(view, stage)
    return { standing: pixel(gpu.gl, 6, 6), lyingGone: pixel(gpu.gl, 9, 3) }
  },
}

/** A 2×1 texture, red then blue, nearest. */
function strip(gpu: any, wrap: 'clamp' | 'repeat' = 'clamp') {
  const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255])
  return texture(gpu, new ImageData(data, 2, 1), { scaleMode: 'nearest', wrap })
}

Object.assign((window as any).drawTest, {
  /** The blue half of a strip, as a frame, stretched over the canvas. */
  framed() {
    const { gpu, view } = start()
    const stage = group()
    add(
      stage,
      sprite(strip(gpu), { frame: [1, 0, 1, 1], width: 20, height: 20 }),
      life,
    )
    draw(view, stage)
    return pixel(gpu.gl, 3, 10)
  },
  /** A 2-pixel strip repeated over 20 pixels: red, blue, red, blue… and an offset of 1 swaps them. */
  tiled() {
    const { gpu, view } = start()
    const stage = group()
    const floor = tiling(strip(gpu, 'repeat'), { width: 20, height: 20 })
    add(stage, floor, life)
    draw(view, stage)
    const before = [pixel(gpu.gl, 4, 5), pixel(gpu.gl, 5, 5)]
    floor.offset = [1, 0]
    draw(view, stage)
    return { before, after: pixel(gpu.gl, 4, 5) }
  },
  /**
   * A tiling of a frame of a sheet, read linearly: a 4 × 4 picture
   * (2 × 2 blocks: red, green over blue, white) packed among magenta,
   * each tile 10 scene pixels. Upright, the middle of each quarter of the
   * first tile and of the second, and its edges' pixels (where a read
   * without the clamp mixes in magenta); turned (`turn` 2), the quarters
   * of a tile and of a sprite of the same frame; trimmed (the picture at
   * 2, 2 of an 8 × 8 one), the quarters and the see-through border.
   */
  framedTiling() {
    const { gpu, view } = start()
    const M = [255, 0, 255, 255]
    const [R, G, B, W] = [
      [255, 0, 0, 255],
      [0, 255, 0, 255],
      [0, 0, 255, 255],
      [255, 255, 255, 255],
    ]
    const sheet = new Uint8ClampedArray(16 * 8 * 4)
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 16; x++) {
        const [px, py] = [(x - 2) % 8, y - 2] // the same picture at 2, 2 and at 10, 2
        const inside = px >= 0 && px < 4 && py >= 0 && py < 4
        const top = py < 2
        const colour = !inside ? M : top ? (px < 2 ? R : G) : px < 2 ? B : W
        sheet.set(colour, (y * 16 + x) * 4)
      }
    const picture = texture(gpu, new ImageData(sheet, 16, 8)) // linear: a read past the frame would mix in magenta
    const at = (points: number[][]) =>
      points.map(([x, y]) => pixel(gpu.gl, x!, y!))
    const quarters = (x: number, y: number) =>
      at([
        [x + 2, y + 2],
        [x + 7, y + 2],
        [x + 2, y + 7],
        [x + 7, y + 7],
      ])
    const tiled = (frame: any, tileScale: [number, number]) => {
      clear(gpu, [0, 0, 0, 1])
      draw(view, tiling(picture, { frame, tileScale, width: 20, height: 20 }))
    }
    tiled([2, 2, 4, 4], [2.5, 2.5])
    const upright = {
      first: quarters(0, 0),
      second: quarters(10, 10),
      edges: at([
        [0, 0],
        [9, 2],
        [2, 9],
        [9, 9],
        [10, 0],
      ]),
    }
    const turnedFrame = [10, 2, 4, 4, 0, 0, 4, 4, 2]
    tiled(turnedFrame, [2.5, 2.5])
    const turnedTile = quarters(10, 0)
    clear(gpu, [0, 0, 0, 1])
    draw(
      view,
      sprite(picture, { frame: turnedFrame as any, width: 10, height: 10 }),
    )
    const turnedSprite = quarters(0, 0)
    tiled([2, 2, 4, 4, 2, 2, 8, 8], [1.25, 1.25])
    const trimmed = {
      quarters: at([
        [3, 3],
        [6, 3],
        [3, 6],
        [6, 6],
      ]),
      border: at([
        [1, 1],
        [8, 8],
        [1, 6],
      ]),
      next: pixel(gpu.gl, 13, 3),
    }
    return {
      upright,
      turned: { tile: turnedTile, sprite: turnedSprite },
      trimmed,
    }
  },
  /**
   * A nine-slice of a trimmed frame (3 × 3: red corners, green middle,
   * at 2, 2 of a 5 × 5 picture, magenta around it in the sheet),
   * stretched to 20 × 20 with 1-pixel borders: as Pixi reads a trimmed
   * texture, what the frame holds fills the box, its border from its edges.
   */
  framedSlice() {
    const { gpu, view } = start()
    const [M, R, G] = [
      [255, 0, 255, 255],
      [255, 0, 0, 255],
      [0, 255, 0, 255],
    ]
    const sheet = new Uint8ClampedArray(7 * 7 * 4)
    for (let y = 0; y < 7; y++)
      for (let x = 0; x < 7; x++) {
        const [px, py] = [x - 2, y - 2]
        const inside = px >= 0 && px < 3 && py >= 0 && py < 3
        const corner = (px === 0 || px === 2) && (py === 0 || py === 2)
        sheet.set(!inside ? M : corner ? R : G, (y * 7 + x) * 4)
      }
    const tex = texture(gpu, new ImageData(sheet, 7, 7), {
      scaleMode: 'nearest',
    })
    const box = nineSlice(tex, {
      frame: [2, 2, 3, 3, 1, 1, 5, 5],
      width: 20,
      height: 20,
      borders: [1, 1, 1, 1],
    })
    draw(view, box)
    return {
      corners: [
        pixel(gpu.gl, 0, 0),
        pixel(gpu.gl, 19, 0),
        pixel(gpu.gl, 19, 19),
        pixel(gpu.gl, 0, 19),
      ],
      middle: pixel(gpu.gl, 10, 10),
      edge: pixel(gpu.gl, 10, 0),
    }
  },
  /** A 3×3 texture, red corners, green middle, stretched to 20×20 with 1-pixel borders kept at 3 scene pixels. */
  sliced() {
    const { gpu, view } = start()
    const R = [255, 0, 0, 255],
      G = [0, 255, 0, 255]
    const data = new Uint8ClampedArray([
      ...R,
      ...G,
      ...R,
      ...G,
      ...G,
      ...G,
      ...R,
      ...G,
      ...R,
    ])
    const tex = texture(gpu, new ImageData(data, 3, 3), {
      scaleMode: 'nearest',
    })
    const stage = group()
    add(
      stage,
      nineSlice(tex, {
        width: 20,
        height: 20,
        borders: [1, 1, 1, 1],
        scaleX: 1,
      }),
      life,
    )
    draw(view, stage)
    return {
      corner: pixel(gpu.gl, 0, 0),
      middle: pixel(gpu.gl, 10, 10),
      edge: pixel(gpu.gl, 10, 0),
    }
  },
  /** For the eye: a nine-slice panel at three sizes, its corners never stretched. */
  picture() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 360, height: 180 })
    document.body.append(canvas)
    const gpu = cable.cable(canvas, { signal: new AbortController().signal })
    const view = renderer(gpu, {
      signal: new AbortController().signal,
      backend: cable,
    })
    clear(gpu, [0.11, 0.21, 0.34, 1])
    const tex = panelTexture(gpu)
    const stage = group()
    for (const [x, y, w, h] of [
      [10, 10, 60, 60],
      [90, 10, 260, 60],
      [10, 90, 340, 80],
    ])
      add(
        stage,
        nineSlice(tex, { x, y, width: w, height: h, borders: [6, 6, 6, 6] }),
        life,
      )
    draw(view, stage)
    return true
  },
})

/** A 16×16 panel: a light border with dark corner notches, a mid-tone middle. */
function panelTexture(gpu: any) {
  const data = new Uint8ClampedArray(16 * 16 * 4)
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const edge = x < 6 || y < 6 || x > 9 || y > 9
      const notch = (x < 3 || x > 12) && (y < 3 || y > 12)
      const c = notch ? [20, 20, 30] : edge ? [241, 250, 238] : [69, 123, 157]
      data.set([...c, 255], (y * 16 + x) * 4)
    }
  return texture(gpu, new ImageData(data, 16, 16), { scaleMode: 'nearest' })
}
