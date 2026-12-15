/** line's assets on a test page served at http://assets.test, drawn with island and cable. */
import * as cable from '../cable/index'
import { clear, readPixels, texture, upload } from '../cable/index'
import { bitmapText, draw, group, renderer, sprite } from '../island/index'
import {
  add,
  assets,
  loadAtlas,
  loadBitmapFont,
  loadImage,
  loadVideo,
} from './index'

const life = { signal: new AbortController().signal }

function start(size = 4) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: size, height: size })
  const gpu = cable.cable(canvas, life)
  clear(gpu, [0, 0, 0, 1])
  return { gpu, view: renderer(gpu, { ...life, backend: cable }) }
}

function pixel(gl: WebGL2RenderingContext) {
  const out = new Uint8Array(4)
  gl.readPixels(1, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return [...out]
}

/** A texture drawn over the whole 4×4 canvas. */
function shown(gpu: any, view: any, tex: any) {
  const stage = group()
  add(stage, sprite(tex, { width: 4, height: 4 }), life)
  draw(view, stage)
  return pixel(gpu.gl)
}

/** A bitmap's size, and its pixels along a row, read through a 2D canvas. */
function sizeOf(bitmap: ImageBitmap) {
  return [bitmap.width, bitmap.height]
}
function rowOf(bitmap: ImageBitmap, y: number, xs: number[]) {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')!
  context.drawImage(bitmap, 0, 0)
  return xs.map((x) => [...context.getImageData(x, y, 1, 1).data])
}

const message = (p: Promise<unknown>) =>
  p.then(
    () => 'no error',
    (e: any) => (e?.name === 'AbortError' ? 'AbortError' : e.message),
  )

;(window as any).assetsTest = {
  async premultiplied() {
    const { gpu, view } = start()
    const bitmap = await loadImage('/half-red.png', life)
    return {
      size: [bitmap.width, bitmap.height],
      px: shown(gpu, view, texture(gpu, bitmap)),
    }
  },
  async svgSizes() {
    const own = await loadImage('/two.svg', life)
    const sharp = await loadImage('/two.svg', { ...life, resolution: 4 })
    const widthOnly = await loadImage('/two.svg', { ...life, width: 4 })
    const heightOnly = await loadImage('/two.svg', { ...life, height: 3 })
    const both = await loadImage('/two.svg', { ...life, width: 4, height: 4 })
    const odd = await loadImage('/two.svg', { ...life, resolution: 1.25 })
    return {
      own: sizeOf(own),
      resolution: sizeOf(sharp),
      row: rowOf(sharp, 2, [2, 3, 4, 5]),
      widthOnly: sizeOf(widthOnly),
      heightOnly: sizeOf(heightOnly),
      both: sizeOf(both),
      roundedUp: sizeOf(odd),
    }
  },
  async svgUnsized() {
    const own = await loadImage('/unsized.svg', life)
    const sized = await loadImage('/unsized.svg', {
      ...life,
      width: 2,
      height: 1,
      resolution: 3,
    })
    return { own: sizeOf(own), sized: sizeOf(sized) }
  },
  async pngSized() {
    const cache = assets(life)
    const big = await loadImage('/strip.png', { ...life, cache, resolution: 2 })
    const own = await loadImage('/strip.png', { ...life, cache })
    const widthOnly = await loadImage('/strip.png', { ...life, width: 4 })
    const heightOnly = await loadImage('/strip.png', { ...life, height: 3 })
    const both = await loadImage('/strip.png', { ...life, width: 4, height: 4 })
    return {
      size: sizeOf(big),
      own: sizeOf(own),
      apart: big !== own,
      widthOnly: sizeOf(widthOnly),
      heightOnly: sizeOf(heightOnly),
      both: sizeOf(both),
    }
  },
  badSize: () =>
    message(
      Promise.resolve().then(() =>
        loadImage('/two.svg', { ...life, resolution: 0 }),
      ),
    ),
  async cached() {
    const cache = assets(life)
    const [a, b] = await Promise.all([
      loadImage('/strip.png', { ...life, cache }),
      loadImage('/strip.png', { ...life, cache }),
    ])
    return a === b
  },
  async callerAbort() {
    const cache = assets(life)
    const mine = new AbortController()
    const first = message(
      loadImage('/strip.png', { signal: mine.signal, cache }),
    )
    const second = loadImage('/strip.png', { ...life, cache }).then(
      (b) => b.width,
    )
    mine.abort()
    return [await first, await second]
  },
  async cacheAbort() {
    const owner = new AbortController()
    const bitmap = await loadImage('/strip.png', {
      signal: owner.signal,
      cache: assets({ signal: owner.signal }),
    })
    const before = bitmap.width
    owner.abort()
    return [before, bitmap.width]
  },
  async atlases() {
    const hash = await loadAtlas('/sheets/hash.json', life)
    const list = await loadAtlas('/sheets/list.json', life)
    return {
      hash: hash.frames,
      list: list.frames,
      animations: hash.animations,
      image: hash.image.width,
    }
  },
  /** A 2×1 pixel font (r red, b blue) loaded twice through one cache, and 'rb' drawn at twice its size on the 4×4 canvas. */
  async pixelFont() {
    const cache = assets(life)
    const font = await loadBitmapFont('/fonts/strip.fnt', { ...life, cache })
    const again = await loadBitmapFont('/fonts/strip.fnt', { ...life, cache })
    const { gpu, view } = start()
    const stage = group()
    add(stage, bitmapText(font, 'rb', { fontSize: 2, fill: 0xffffff }), life)
    draw(view, stage)
    const top = readPixels(gpu, { rect: { x: 0, y: 0, width: 4, height: 1 } })
    return {
      glyphs: Object.keys(font.glyphs),
      distanceRange: font.distanceRange,
      cached: font === again && font.signal === cache.signal,
      row: [0, 1, 2, 3].map((i) => [...top.slice(i * 4, i * 4 + 4)]),
    }
  },
  /** A font loaded without a cache: its picture is closed when the caller's signal aborts. */
  async fontWithoutCache() {
    const mine = new AbortController()
    const font = await loadBitmapFont('/fonts/strip.fnt', {
      signal: mine.signal,
    })
    const before = font.atlas.width
    mine.abort()
    return [before, font.atlas.width, font.signal === mine.signal]
  },
  /** The red 1×1 frame of a sheet packed at half size: as its full-size twin's 2×2, in the corner of the 4×4 canvas; its first three rows. */
  async halfSheet() {
    const atlas = await loadAtlas('/sheets/half.json', life)
    const { gpu, view } = start()
    const sheet = texture(gpu, atlas.image, {
      scaleMode: 'nearest',
      resolution: atlas.resolution,
    })
    const stage = group()
    add(stage, sprite(sheet, { frame: atlas.frames.red! }), life)
    draw(view, stage)
    const rows = readPixels(gpu, { rect: { x: 0, y: 0, width: 4, height: 3 } })
    const at = (i: number) => [...rows.slice(i * 4, i * 4 + 4)]
    return {
      resolution: atlas.resolution,
      rows: [0, 1, 2].map((y) => [0, 1, 2, 3].map((x) => at(y * 4 + x))),
    }
  },
  /** A rotated frame, trimmed out of a 4×1 picture: drawn over the 4×4 canvas, its top row. */
  async rotated() {
    const atlas = await loadAtlas('/sheets/rotated.json', life)
    const { gpu, view } = start()
    const sheet = texture(gpu, atlas.image, { scaleMode: 'nearest' })
    const frame = atlas.frames.strip!
    const stage = group()
    add(stage, sprite(sheet, { frame, scaleY: 4 }), life)
    draw(view, stage)
    const top = readPixels(gpu, { rect: { x: 0, y: 0, width: 4, height: 1 } })
    return [0, 1, 2, 3].map((i) => [...top.slice(i * 4, i * 4 + 4)])
  },
  missing: () => message(loadImage('/missing.png', life)),
  /** A picture and an SVG the browser can't decode: the browser's own error is the cause. */
  async undecodable() {
    const causeOf = (url: string) =>
      loadImage(url, life).then(
        () => 'no error',
        (e: Error) => [e.message, e.cause instanceof Error],
      )
    return [await causeOf('/broken.png'), await causeOf('/broken.svg')]
  },
  /** The resize after decoding fails: the decoded picture is closed anyway. */
  async resizeFails() {
    const real = globalThis.createImageBitmap
    const made: ImageBitmap[] = []
    globalThis.createImageBitmap = (async (...args: [ImageBitmapSource]) => {
      if (made.length > 0) throw new Error('too big')
      const bitmap = await real(...args)
      made.push(bitmap)
      return bitmap
    }) as typeof createImageBitmap
    try {
      await loadImage('/strip.png', { ...life, width: 4 }).catch(() => {})
    } finally {
      globalThis.createImageBitmap = real
    }
    return made[0]!.width // 0 once closed
  },
  /** A video asked for with a signal already aborted: nothing loads. */
  videoAlreadyAborted: () =>
    message(loadVideo('/never.mp4', { signal: AbortSignal.abort() })),
  /** A video the server doesn't have: the video's own error is the cause. */
  videoMissing: () =>
    loadVideo('/missing.mp4', life).then(
      () => 'no error',
      (e: Error) => [
        e.message.startsWith('line: /missing.mp4 couldn'),
        e.cause instanceof MediaError,
      ],
    ),
  /** A canvas red, then green: upload changes what the texture shows. */
  uploaded() {
    const { gpu, view } = start()
    const source = document.createElement('canvas')
    Object.assign(source, { width: 1, height: 1 })
    const paint = (c: string) => {
      const ctx = source.getContext('2d')!
      ctx.fillStyle = c
      ctx.fillRect(0, 0, 1, 1)
    }
    paint('#f00')
    const tex = texture(gpu, source)
    const before = shown(gpu, view, tex)
    paint('#0f0')
    upload(gpu, tex, source)
    const tooBig = Object.assign(document.createElement('canvas'), {
      width: 2,
      height: 2,
    })
    let refused = ''
    try {
      upload(gpu, tex, tooBig)
    } catch (e) {
      refused = (e as Error).message
    }
    return { before, after: shown(gpu, view, tex), refused }
  },
  /** A video recorded here from a canvas (MediaRecorder), loaded, and its frame uploaded. */
  async video() {
    const source = Object.assign(document.createElement('canvas'), {
      width: 8,
      height: 8,
    })
    const ctx = source.getContext('2d')!
    const recorder = new MediaRecorder(source.captureStream(30), {
      mimeType: 'video/webm',
    })
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    const done = new Promise((r) => (recorder.onstop = r))
    recorder.start()
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = `rgb(${i * 25},0,0)`
      ctx.fillRect(0, 0, 8, 8)
      await new Promise(requestAnimationFrame) // the stream takes a frame
    }
    recorder.stop()
    await done
    const url = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }))
    const clip = await loadVideo(url, life)
    const { gpu } = start()
    const tex = texture(gpu, clip)
    upload(gpu, tex, clip)
    return [clip.videoWidth, clip.videoHeight, tex.width]
  },
}
