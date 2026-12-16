/** island's text on a test page, drawn with cable: pixels and draw calls read back. */
import * as cable from '../cable/index'
import { clear, texture } from '../cable/index'
import {
  bitmapFont,
  bitmapText,
  boundsOf,
  draw,
  fill,
  graphics,
  group,
  linearGradient,
  rect,
  renderer,
  splitText,
  sprite,
  text,
} from './index'
import { textSize } from './text'
import { loadFont } from '../glyph/load-font'
import { add } from '../line/index'

const life = { signal: new AbortController().signal }

function start(width: number, height: number, antialias = false) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  document.body.append(canvas)
  const gpu = cable.cable(canvas, { ...life, antialias })
  clear(gpu, [0, 0, 0, 1])
  const calls = { count: 0 }
  const original = gpu.gl.drawElements.bind(gpu.gl)
  gpu.gl.drawElements = (...args) => (calls.count++, original(...args))
  return { gpu, view: renderer(gpu, { ...life, backend: cable }), calls }
}

/** The pixel at (x, y), counted from the top. */
function pixel(gl: WebGL2RenderingContext, x: number, y: number) {
  const out = new Uint8Array(4)
  gl.readPixels(
    Math.round(x),
    gl.drawingBufferHeight - 1 - Math.round(y),
    1,
    1,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    out,
  )
  return [...out]
}

const block = () =>
  bitmapFont({ fontFamily: 'monospace', characters: '█', ...life })

;(window as any).textTest = {
  /** A big full-block character in red: its middle is red, past it is black. */
  browserText() {
    const { gpu, view } = start(160, 120)
    const stage = group()
    const node = text('█', {
      fontFamily: 'monospace',
      fontSize: 60,
      fill: 'rgb(255, 0, 0)',
      x: 10,
      y: 10,
    })
    add(stage, node, life)
    draw(view, stage)
    return {
      inside: pixel(gpu.gl, 10 + node.width / 2, 10 + node.height / 2),
      outside: pixel(gpu.gl, 150, 110),
    }
  },
  /**
   * The same outlined, shadowed text and bitmap text with their colours
   * written as CSS, as 0xRRGGBB and as arrays: how many pixels differ
   * from the CSS one, and how many are red at all.
   */
  colorForms() {
    const forms = [
      { fill: 'red', stroke: 'lime', shadow: 'rgb(0 0 255 / 50%)' },
      { fill: 0xff0000, stroke: 0x00ff00, shadow: [0, 0, 1, 0.5] as const },
      {
        fill: [1, 0, 0] as const,
        stroke: [0, 1, 0, 1] as const,
        shadow: [0, 0, 1, 0.5] as const,
      },
    ]
    const drawn = forms.map((form) => {
      const { gpu, view } = start(120, 80)
      const stage = group()
      const effects = {
        stroke: { color: form.stroke, width: 4 },
        dropShadow: { color: form.shadow, blur: 0, distance: 6, angle: 0 },
      }
      const style = { fontFamily: 'monospace', fontSize: 30, fill: form.fill }
      add(stage, text('█', { ...style, ...effects, x: 4, y: 4 }), life)
      add(
        stage,
        bitmapText(block(), '█', { fill: form.fill, x: 70, y: 4 }),
        life,
      )
      draw(view, stage)
      return everyPixel(gpu.gl)
    })
    const differing = (a: Uint8Array, b: Uint8Array) =>
      a.filter((value, i) => value !== b[i]).length
    const red = drawn[0]!.filter((value, i) => i % 4 === 0 && value > 200)
    return {
      differing: drawn.slice(1).map((pixels) => differing(pixels, drawn[0]!)),
      red: red.length,
    }
  },
  /**
   * A red H (its ink inside the line) with and without a blue shadow, anchored at its top
   * left, middle and bottom right: where its red is (left, right, top,
   * bottom columns and rows), its size and its bounds. And the size a
   * 4-pixel stroke adds.
   */
  shadowKeptOut() {
    const run = (anchor: [number, number], shadowed: boolean) => {
      const { gpu, view } = start(240, 160)
      const stage = group()
      const node = text('H', {
        fontFamily: 'monospace',
        fontSize: 40,
        fill: 'rgb(255, 0, 0)',
        anchor,
        x: 120,
        y: 80,
        ...(shadowed && {
          dropShadow: { color: 'blue', blur: 3, distance: 12, angle: 0.6 },
        }),
      })
      add(stage, node, life)
      draw(view, stage)
      const all = everyPixel(gpu.gl)
      const { drawingBufferWidth: w, drawingBufferHeight: h } = gpu.gl
      let [left, right, top, bottom] = [w, -1, h, -1]
      for (let row = 0; row < h; row++)
        for (let x = 0; x < w; x++) {
          const at = ((h - 1 - row) * w + x) * 4
          if (all[at]! < 200) continue
          left = Math.min(left, x)
          right = Math.max(right, x)
          top = Math.min(top, row)
          bottom = Math.max(bottom, row)
        }
      const bounds = boundsOf(node, { root: stage })
      return {
        red: [left, right, top, bottom],
        size: [node.width, node.height],
        bounds: [bounds.x, bounds.y, bounds.width, bounds.height],
      }
    }
    const anchors: [number, number][] = [
      [0, 0],
      [0.5, 0.5],
      [1, 1],
    ]
    const style = { fontFamily: 'monospace', fontSize: 40 }
    const plain = textSize(text('█', style))
    const stroked = textSize(
      text('█', { ...style, stroke: { color: 'lime', width: 4 } }),
    )
    return {
      anchored: anchors.map((anchor) => ({
        plain: run(anchor, false),
        shadowed: run(anchor, true),
      })),
      stroke: [stroked.width - plain.width, stroked.height - plain.height],
    }
  },
  /** The same word drawn upright, in italics and in small capitals, by the browser and from a font island draws: how many pixels each differs from the upright one by. */
  fontStyles() {
    const shown = (
      make: (style: {
        fontStyle?: 'italic'
        fontVariant?: 'small-caps'
      }) => Parameters<typeof add>[1],
      style: { fontStyle?: 'italic'; fontVariant?: 'small-caps' },
    ) => {
      const { gpu, view } = start(200, 60)
      const stage = group()
      add(stage, make(style), life)
      draw(view, stage)
      return everyPixel(gpu.gl)
    }
    const differing = (a: Uint8Array, b: Uint8Array) =>
      a.filter((value, i) => value !== b[i]).length
    const looks = [
      {},
      { fontStyle: 'italic' as const },
      { fontVariant: 'small-caps' as const },
    ]
    const browser = looks.map((style) =>
      shown(
        (style) =>
          text('Habla', {
            fontFamily: 'serif',
            fontSize: 36,
            fill: 'white',
            x: 4,
            y: 4,
            ...style,
          }),
        style,
      ),
    )
    const fromFont = looks.map((style) =>
      shown(
        (style) =>
          bitmapText(
            bitmapFont({
              fontFamily: 'serif',
              characters: 'HablABL',
              ...style,
              ...life,
            }),
            'Habla',
            { fontSize: 36, x: 4, y: 4 },
          ),
        style,
      ),
    )
    return {
      text: browser.slice(1).map((pixels) => differing(pixels, browser[0]!)),
      bitmap: fromFont
        .slice(1)
        .map((pixels) => differing(pixels, fromFont[0]!)),
    }
  },
  /**
   * Gradients in a text: a block filled with a global gradient beside a
   * rectangle of graphics with the same gradient over the same pixels
   * (the most any colour differs, along the block's middle row); two
   * lines with a local, top-to-bottom gradient (the most a pixel of the
   * first line differs from the one a line below); and an outline with
   * a gradient around red letters (whether the letters stay red and the
   * outline changes colour along it).
   */
  gradientText() {
    const stops = [
      { offset: 0, color: 0xff0000 },
      { offset: 1, color: 0x0000ff },
    ]
    const style = { fontFamily: 'monospace', fontSize: 60 }
    const across = linearGradient({
      start: [0, 0],
      end: [120, 0],
      colorStops: stops,
      textureSpace: 'global',
    })
    const blockRow = (make: 'text' | 'graphics') => {
      const { gpu, view } = start(160, 100)
      const stage = group()
      const block = text('█', { ...style, fill: across, x: 10, y: 10 })
      add(stage, block, life)
      draw(view, stage)
      const { width, height } = block
      if (make === 'graphics') {
        clear(gpu, [0, 0, 0, 1])
        const g = graphics({ x: 10, y: 10 })
        rect(g, 0, 0, width, height)
        fill(g, across)
        draw(view, g)
      }
      const all = everyPixel(gpu.gl)
      const row = Math.round(10 + height / 2)
      const out: number[][] = []
      for (let x = Math.ceil(10 + 4); x < 10 + width - 4; x++) {
        const at = ((gpu.gl.drawingBufferHeight - 1 - row) * 160 + x) * 4
        out.push([all[at]!, all[at + 1]!, all[at + 2]!])
      }
      return out
    }
    const fromText = blockRow('text')
    const fromGraphics = blockRow('graphics')
    let most = 0
    fromText.forEach((rgb, i) =>
      rgb.forEach(
        (c, k) => (most = Math.max(most, Math.abs(c - fromGraphics[i]![k]!))),
      ),
    )

    const down = linearGradient({
      start: [0, 0],
      end: [0, 1],
      colorStops: stops,
    })
    const lines = (() => {
      const { gpu, view } = start(120, 200)
      const node = text('█\n█', { ...style, fill: down, x: 10, y: 10 })
      draw(view, node)
      const all = everyPixel(gpu.gl)
      const lineHeight = node.height / 2
      const x = Math.round(10 + node.width / 2)
      let worst = 0
      for (let y = 14; y < 10 + lineHeight - 4; y++) {
        const at = (row: number) =>
          ((gpu.gl.drawingBufferHeight - 1 - row) * 120 + x) * 4
        const [a, b] = [at(y), at(Math.round(y + lineHeight))]
        for (let c = 0; c < 3; c++)
          worst = Math.max(worst, Math.abs(all[a + c]! - all[b + c]!))
      }
      return {
        worst,
        topRed: all[at0(gpu.gl, x, 14)]!,
        bottomBlue: all[at0(gpu.gl, x, Math.round(10 + lineHeight - 5)) + 2]!,
      }
    })()

    const outline = (() => {
      const { gpu, view } = start(200, 100)
      const node = text('H', {
        ...style,
        fill: 0x00ff00,
        stroke: { color: across, width: 8 },
        x: 10,
        y: 10,
      })
      draw(view, node)
      const all = everyPixel(gpu.gl)
      const midRow = Math.round(10 + node.height / 2)
      // the H's crossbar: green inside; the outline's leftmost and rightmost pixels on the row
      let [first, last] = [-1, -1]
      for (let x = 0; x < 200; x++) {
        const at = at0(gpu.gl, x, midRow)
        const lit = all[at]! + all[at + 1]! + all[at + 2]! > 200
        if (lit && first < 0) first = x
        if (lit) last = x
      }
      const left = all.slice(
        at0(gpu.gl, first, midRow),
        at0(gpu.gl, first, midRow) + 3,
      )
      const right = all.slice(
        at0(gpu.gl, last, midRow),
        at0(gpu.gl, last, midRow) + 3,
      )
      return { left: [...left], right: [...right] }
    })()
    return { most, lines, outline }
  },
  /**
   * The same word whole and trimmed to its ink, anchored at its top
   * left at (20, 20), and trimmed with an outline: each one's size,
   * bounds, and where its red is (left, right, top, bottom).
   */
  trimmed() {
    const run = (fields: Partial<Parameters<typeof text>[1]>) => {
      const { gpu, view } = start(300, 140)
      const stage = group()
      const node = text('TRIM', {
        fontFamily: 'sans-serif',
        fontSize: 60,
        fill: 'rgb(255, 0, 0)',
        x: 20,
        y: 20,
        ...fields,
      })
      add(stage, node, life)
      draw(view, stage)
      const all = everyPixel(gpu.gl)
      let [left, right, top, bottom] = [300, -1, 140, -1]
      for (let y = 0; y < 140; y++)
        for (let x = 0; x < 300; x++) {
          const at = at0(gpu.gl, x, y)
          if (all[at]! + all[at + 1]! < 120) continue // red or green past half: ink or outline
          left = Math.min(left, x)
          right = Math.max(right, x)
          top = Math.min(top, y)
          bottom = Math.max(bottom, y)
        }
      const b = boundsOf(node, { root: stage })
      return {
        size: [node.width, node.height],
        bounds: [b.x, b.y, b.width, b.height],
        ink: [left, right, top, bottom],
      }
    }
    return {
      whole: run({}),
      trimmed: run({ trim: true }),
      outlined: run({ trim: true, stroke: { color: 0x00ff00, width: 6 } }),
    }
  },
  /**
   * Runs: the same words as runs in one style and as one string,
   * wrapped (how many bytes differ); two blocks in two colours (the
   * colour of each); a small run beside a big one (the line's height
   * against the big one's alone, and where each one's ink ends below).
   */
  runs() {
    const pictureOf = (content: Parameters<typeof text>[0]) => {
      const { gpu, view } = start(200, 160)
      const node = text(content, {
        fontFamily: 'sans-serif',
        fontSize: 24,
        fill: 'white',
        wordWrap: true,
        wordWrapWidth: 120,
        x: 4,
        y: 4,
      })
      draw(view, node)
      return everyPixel(gpu.gl)
    }
    const whole = pictureOf('to be or not to be, that is the question')
    const asRuns = pictureOf([
      { text: 'to be or no' },
      { text: 't to be, that is ' },
      { text: 'the question' },
    ])
    const differing = whole.filter((value, i) => value !== asRuns[i]).length

    const colours = (() => {
      const { gpu, view } = start(200, 80)
      const node = text(
        [{ text: '██' }, { text: '██', style: { fill: 'rgb(0, 0, 255)' } }],
        {
          fontFamily: 'monospace',
          fontSize: 40,
          fill: 'rgb(255, 0, 0)',
          x: 0,
          y: 0,
        },
      )
      draw(view, node)
      return {
        left: pixel(gpu.gl, node.width * 0.2, node.height / 2),
        right: pixel(gpu.gl, node.width * 0.8, node.height / 2),
      }
    })()

    const tall = (() => {
      const { gpu, view } = start(200, 120)
      const style = {
        fontFamily: 'sans-serif',
        fill: 'rgb(255, 0, 0)',
        x: 0,
        y: 0,
      }
      const big = text('H', { ...style, fontSize: 60 })
      const mixed = text(
        [{ text: 'H' }, { text: 'H', style: { fontSize: 60 } }],
        {
          ...style,
          fontSize: 20,
        },
      )
      draw(view, mixed)
      const all = everyPixel(gpu.gl)
      // the lowest red row of each H: the small one's columns first, then the big one's
      const lowest = (from: number, to: number) => {
        let found = -1
        for (let y = 0; y < 120; y++)
          for (let x = from; x < to; x++)
            if (all[at0(gpu.gl, x, y)]! > 128) found = y
        return found
      }
      const smallWidth = text('H', { ...style, fontSize: 20 })
      draw(view, smallWidth) // measured by drawing
      const split = Math.round(smallWidth.width) - 1
      return {
        heights: [mixed.height, (draw(view, big), big.height)],
        bottoms: [lowest(0, split), lowest(split + 2, 120)],
      }
    })()
    return { differing, colours, tall }
  },
  /** A word with kerning pairs from a font island draws and from the browser, at one size: their widths, and how many pairs the font kept. */
  kerning() {
    const style = { fontFamily: 'serif', fontSize: 64 }
    const font = bitmapFont({ ...style, characters: 'AVTowaye.', ...life })
    const word = 'AVAToway.'
    const fromFont = bitmapText(font, word, { fontSize: 64 })
    const { gpu, view } = start(10, 10)
    draw(view, fromFont)
    const browser = textSize(text(word, style))
    void gpu
    return {
      font: fromFont.width,
      browser: browser.width,
      pairs: Object.keys(font.kernings).length,
    }
  },
  /**
   * A plain font island draws (`distance: false`) and a text with
   * `scaleMode: 'nearest'`, each scaled 4 at whole pixels, beside the
   * same in their defaults: how many runs of one lit value along a row
   * are shorter than 4 pixels (0 when every pixel of the atlas or
   * texture shows as 4 wide), and how many runs are lit at all.
   */
  nearest() {
    // scaled 4 and read nearest, every pixel of the atlas or texture is 4 pixels wide wherever it lands: no run of one lit value shorter than 4
    const blocky = (make: () => Parameters<typeof add>[1]) => {
      const { gpu, view } = start(240, 160)
      const stage = group()
      add(stage, make(), life)
      draw(view, stage)
      const all = everyPixel(gpu.gl)
      let [short, lit] = [0, 0]
      for (let y = 0; y < 160; y++) {
        let [value, length] = [-1, 0]
        for (let x = 0; x <= 240; x++) {
          const here = x < 240 ? all[at0(gpu.gl, x, y)]! : -1
          if (here === value) {
            length++
            continue
          }
          if (value > 0 && length < 4) short++
          if (value > 0) lit++
          ;[value, length] = [here, 1]
        }
      }
      return { short, lit }
    }
    const font = (distance: boolean) =>
      bitmapFont({
        fontFamily: 'sans-serif',
        fontSize: 16,
        characters: 'Hi',
        distance,
        ...life,
      })
    const scaled = { x: 8, y: 8, scaleX: 4, scaleY: 4 }
    return {
      plainFont: blocky(() =>
        bitmapText(font(false), 'Hi', {
          fontSize: 16,
          fill: 'white',
          ...scaled,
        }),
      ),
      distanceFont: blocky(() =>
        bitmapText(font(true), 'Hi', {
          fontSize: 16,
          fill: 'white',
          ...scaled,
        }),
      ),
      nearestText: blocky(() =>
        text('Hi', {
          fontFamily: 'sans-serif',
          fontSize: 16,
          fill: 'white',
          scaleMode: 'nearest',
          resolution: 1,
          ...scaled,
        }),
      ),
      linearText: blocky(() =>
        text('Hi', {
          fontFamily: 'sans-serif',
          fontSize: 16,
          fill: 'white',
          resolution: 1,
          ...scaled,
        }),
      ),
    }
  },
  /** A word wider than its wrap width, with and without breakWords: each one's size, and one line's height. */
  brokenWord() {
    const style = {
      fontFamily: 'sans-serif',
      fontSize: 20,
      wordWrap: true,
      wordWrapWidth: 60,
    }
    const kept = textSize(text('incomprehensibilities', style))
    const broken = textSize(
      text('incomprehensibilities', { ...style, breakWords: true }),
    )
    const line = textSize(text('x', style)).height
    return { kept, broken, line }
  },
  /** A signed-distance block drawn at four times its size: solid inside, black outside, a narrow edge. */
  crisp() {
    const { gpu, view } = start(220, 220)
    const stage = group()
    const node = bitmapText(block(), '█', {
      fontSize: 128,
      fill: 'red',
      x: 20,
      y: 20,
    })
    add(stage, node, life)
    draw(view, stage)
    const y = 20 + node.height / 2
    const row = Array.from({ length: 220 }, (_, x) => pixel(gpu.gl, x, y)[0]!)
    const ramp = row.filter((r) => r > 25 && r < 230).length
    return {
      inside: pixel(gpu.gl, 20 + node.width / 2, y),
      outside: pixel(gpu.gl, 5, y),
      ramp,
      width: node.width,
    }
  },
  /** An "N" shown at four times its drawn size: where its left stroke's edge falls on each row. */
  straightEdge() {
    const { gpu, view } = start(320, 320)
    const font = bitmapFont({
      fontFamily: 'sans-serif',
      characters: 'N',
      ...life,
    })
    const stage = group()
    const node = bitmapText(font, 'N', {
      fontSize: font.fontSize * 4,
      fill: 'red',
      x: 10,
      y: 0,
    })
    add(stage, node, life)
    draw(view, stage)
    const rows = Array.from(
      { length: 120 },
      (_, i) => Math.round(node.height * 0.3) + i,
    )
    const all = everyPixel(gpu.gl)
    return rows.map((y) => firstRed(all, gpu.gl, y))
  },
  /** A character the font doesn't have is reported once, however often it's drawn. */
  missing() {
    const { view } = start(40, 40)
    const reported: string[] = []
    const keep = window.reportError
    window.reportError = (e: unknown) =>
      void reported.push((e as Error).message)
    const stage = group()
    add(stage, bitmapText(block(), '█?█?', {}), life)
    draw(view, stage)
    draw(view, stage)
    window.reportError = keep
    return reported
  },
  /** A bitmap font's signal ends it: drawing with it afterwards says so. */
  ended() {
    const { view } = start(40, 40)
    const stop = new AbortController()
    const font = bitmapFont({
      fontFamily: 'monospace',
      characters: '█',
      signal: stop.signal,
    })
    const stage = group()
    add(stage, bitmapText(font, '█', {}), life)
    draw(view, stage)
    stop.abort()
    try {
      draw(view, stage)
      return 'drew'
    } catch (error) {
      return (error as Error).message
    }
  },
  /** A bitmap font of plain pixels so big its glyph is wider than the atlas: what making it throws. */
  glyphPastAtlas() {
    try {
      bitmapFont({
        fontFamily: 'monospace',
        characters: '█',
        fontSize: 1000,
        distance: false,
        ...life,
      })
      return 'made'
    } catch (error) {
      return (error as Error).message
    }
  },
  /** A text of no runs (what tagged('') gives) beside one of an empty string, both outlined: their sizes, drawn. */
  emptyRuns() {
    const { view } = start(40, 40)
    const style = { fontSize: 20, stroke: { color: 'white', width: 4 } }
    const [none, empty] = [text([], style), text('', style)]
    const stage = group()
    add(stage, none, life)
    add(stage, empty, life)
    draw(view, stage)
    return { none: textSize(none), empty: textSize(empty) }
  },
  /** Sprites under a bitmap text: the text needs its own batch, so two draw calls. */
  calls() {
    const { gpu, view, calls } = start(100, 100)
    const stage = group()
    const white = texture(
      gpu,
      new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1),
    )
    for (let i = 0; i < 5; i++)
      add(stage, sprite(white, { x: i * 10, width: 8, height: 8 }), life)
    add(stage, bitmapText(block(), '██', { y: 40 }), life)
    draw(view, stage)
    return calls.count
  },
  /** For the eye: a wrapped, centred, outlined and shadowed text; right-to-left lines; bitmap text at three sizes. */
  picture() {
    const { gpu, view } = start(480, 300, true)
    clear(gpu, [0.11, 0.21, 0.34, 1])
    const stage = group()
    const style = {
      fontFamily: 'sans-serif',
      fontSize: 22,
      fontWeight: 'bold',
      fill: '#f1faee',
      align: 'center' as const,
    }
    const effects = {
      stroke: { color: '#e63946', width: 4 },
      dropShadow: {
        color: 'rgba(0,0,0,0.6)',
        blur: 4,
        distance: 4,
        angle: Math.PI / 4,
      },
    }
    add(
      stage,
      text('Nexo draws text the browser lays out, wrapped and centred', {
        ...style,
        ...effects,
        wordWrap: true,
        wordWrapWidth: 220,
        x: 16,
        y: 12,
      }),
      life,
    )
    add(
      stage,
      text('مرحبا بالعالم', {
        fontFamily: 'sans-serif',
        fontSize: 26,
        fill: '#a8dadc',
        x: 290,
        y: 20,
      }),
      life,
    )
    add(
      stage,
      text('שלום עולם', {
        fontFamily: 'sans-serif',
        fontSize: 26,
        fill: '#a8dadc',
        x: 290,
        y: 64,
      }),
      life,
    )
    const font = bitmapFont({
      fontFamily: 'sans-serif',
      characters: 'Nexo 8',
      ...life,
    })
    for (const [size, y] of [
      [16, 150],
      [32, 172],
      [64, 205],
    ] as const)
      add(
        stage,
        bitmapText(font, 'Nexo 8', {
          fontSize: size,
          fill: '#e63946',
          x: 16,
          y,
        }),
        life,
      )
    draw(view, stage)
    return true
  },
  /** A stroked text measured before its first draw, then after it: the same size, near enough. */
  measuredBeforeDrawn() {
    const { view } = start(200, 80)
    const stage = group()
    const title = text('Arcade', {
      fontSize: 30,
      stroke: { color: 'white', width: 4 },
      x: 10,
    })
    add(stage, title, life)
    const before = boundsOf(title, { root: stage })
    const unchanged = [title.width, title.height] // a query: the node is left as it was
    draw(view, stage)
    const after = boundsOf(title, { root: stage })
    return {
      unchanged,
      before: [before.x, before.width, before.height],
      after: [after.x, after.width, after.height],
    }
  },
  /**
   * letterSpacing: how much wider it makes a text of two letters (one
   * gap between them, none after the last), how far splitText moves the
   * second letter, and what a spacing that isn't a number says.
   */
  spaced() {
    const { view } = start(300, 80)
    const stage = group()
    const plain = text('AB', { fontSize: 30 })
    const spaced = text('AB', { fontSize: 30, letterSpacing: 10 })
    add(stage, plain, life)
    add(stage, spaced, life)
    draw(view, stage)
    const second = (node: typeof plain) =>
      splitText(node, { add, ...life }).chars[1]!.x // both letters in one word: x is from the word's start
    let thrown = 'no error'
    try {
      textSize(text('AB', { letterSpacing: Number.NaN }))
    } catch (error) {
      thrown = (error as Error).message
    }
    return {
      wider: spaced.width - plain.width,
      moved: second(spaced) - second(plain),
      thrown,
    }
  },
  /** A drawn text made longer: measured at its new size before the next draw. */
  measuredAfterChange() {
    const { view } = start(200, 80)
    const stage = group()
    const title = text('Arc', { fontSize: 30 })
    add(stage, title, life)
    draw(view, stage)
    title.content = 'Arcade arcade'
    const changed = boundsOf(title, { root: stage }).width
    const stale = title.width // what the last draw measured
    draw(view, stage)
    return { stale, changed, drawn: title.width }
  },
  /**
   * A drawn text asked for its bounds three times, nothing changed: how
   * many times the browser measured text, and how many 2D contexts were
   * made for it, in those three.
   */
  measuredOnce() {
    const { view } = start(200, 80)
    const stage = group()
    const title = text('Arcade', { fontSize: 30 })
    add(stage, title, life)
    draw(view, stage)
    const counted = { measures: 0, contexts: 0 }
    const measure = OffscreenCanvasRenderingContext2D.prototype.measureText
    const context = OffscreenCanvas.prototype.getContext
    OffscreenCanvasRenderingContext2D.prototype.measureText = function (t) {
      counted.measures++
      return measure.call(this, t)
    }
    OffscreenCanvas.prototype.getContext = function (
      this: OffscreenCanvas,
      ...args: Parameters<OffscreenCanvas['getContext']>
    ) {
      counted.contexts++
      return context.apply(this, args)
    } as OffscreenCanvas['getContext']
    try {
      for (let i = 0; i < 3; i++) boundsOf(title, { root: stage })
    } finally {
      OffscreenCanvasRenderingContext2D.prototype.measureText = measure
      OffscreenCanvas.prototype.getContext = context
    }
    return counted
  },
  /** A drawn text whose style object is changed in place: its width before, after, and drawn after. */
  measuredAfterStyleChange() {
    const { view } = start(400, 120)
    const stage = group()
    const title = text('Arcade', { fontSize: 20 })
    add(stage, title, life)
    draw(view, stage)
    const before = boundsOf(title, { root: stage }).width
    title.style.fontSize = 40
    const changed = boundsOf(title, { root: stage }).width
    draw(view, stage)
    return { before, changed, drawn: title.width }
  },
  /**
   * A text in a web font nobody waited for, drawn before it arrives, then
   * again the frame after it has: its width each time, whether the font
   * arrived (nothing here loads it but the text), and the width the font
   * gives.
   */
  async lateFont() {
    const face = new FontFace('Late Mono', 'url(http://island.test/late.ttf)')
    document.fonts.add(face)
    const { view } = start(400, 120)
    const stage = group()
    const title = text('iiiii', { fontFamily: '"Late Mono"', fontSize: 40 })
    add(stage, title, life)
    draw(view, stage)
    const before = title.width
    const arrived = await Promise.race([
      face.loaded.then(() => true),
      new Promise<boolean>((done) => setTimeout(() => done(false), 3000)),
    ])
    await new Promise(requestAnimationFrame)
    draw(view, stage)
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
    ctx.font = '40px "Late Mono"'
    const expected = ctx.measureText('iiiii').width
    document.fonts.delete(face)
    return { arrived, before, drawn: title.width, expected }
  },
  /**
   * A text in a font glyph's `loadFont` is still loading (it puts the
   * font in the page only once loaded), drawn before it arrives, then
   * again the frame after: its width each time and the width the font
   * gives.
   */
  async loadFontLate() {
    const loading = new AbortController()
    const font = loadFont(
      {
        family: 'Loaded Late',
        files: [{ src: 'http://island.test/late.ttf' }],
      },
      { signal: loading.signal },
    )
    const { view } = start(400, 120)
    const stage = group()
    const title = text('iiiii', { fontFamily: '"Loaded Late"', fontSize: 40 })
    add(stage, title, life)
    draw(view, stage)
    const before = title.width
    await font
    await new Promise(requestAnimationFrame)
    draw(view, stage)
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
    ctx.font = '40px "Loaded Late"'
    const expected = ctx.measureText('iiiii').width
    loading.abort()
    return { before, drawn: title.width, expected }
  },
  /**
   * The widths of the textures a text is painted into, at renderer
   * resolution 1: as the draw's (null), at its own 2, back to null; and
   * its width in CSS pixels each time.
   */
  ownResolution() {
    const { gpu } = start(200, 80)
    const painted: number[] = []
    const backend = {
      ...cable,
      upload: (
        gpu: cable.Cable,
        picture: cable.Texture,
        source: OffscreenCanvas,
      ) => {
        painted.push(source.width)
        return cable.upload(gpu, picture, source)
      },
      texture: (...args: Parameters<typeof cable.texture>) => {
        painted.push((args[1] as OffscreenCanvas).width)
        return cable.texture(...args)
      },
    }
    const view = renderer(gpu, { ...life, backend })
    const label = text('Alice', { fontSize: 16 })
    const widths: number[] = []
    for (const resolution of [null, 2, null]) {
      label.resolution = resolution
      draw(view, label)
      widths.push(label.width)
    }
    return { painted, widths }
  },
}

/** The whole drawing buffer at once: one read, not one per pixel. */
/** Where pixel (x, y), counted from the top, starts in `everyPixel`'s bytes. */
function at0(gl: WebGL2RenderingContext, x: number, y: number): number {
  return ((gl.drawingBufferHeight - 1 - y) * gl.drawingBufferWidth + x) * 4
}

function everyPixel(gl: WebGL2RenderingContext): Uint8Array {
  const { drawingBufferWidth: w, drawingBufferHeight: h } = gl
  const out = new Uint8Array(w * h * 4)
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return out
}

/** The first column from the left whose red passes half, on row `y` (from the top). */
function firstRed(
  all: Uint8Array,
  gl: WebGL2RenderingContext,
  y: number,
): number {
  const { drawingBufferWidth: w, drawingBufferHeight: h } = gl
  const row = (h - 1 - y) * w
  for (let x = 0; x < w; x++) if (all[(row + x) * 4]! > 128) return x
  return -1
}
