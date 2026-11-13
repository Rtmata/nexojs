/** line's assets on a test page served at http://assets.test, drawn with island and cable. */
import * as cable from '../cable/index'
import { clear, texture, upload } from '../cable/index'
import { draw, group, renderer, sprite } from '../island/index'
import { add, assets, loadAtlas, loadImage, loadVideo } from './index'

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
    return { hash: hash.frames, list: list.frames, image: hash.image.width }
  },
  rotated: () => message(loadAtlas('/sheets/rotated.json', life)),
  missing: () => message(loadImage('/missing.png', life)),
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
      await new Promise((r) => setTimeout(r, 30))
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
