/** island's pixel-art scaling drawn with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import {
  clear,
  framebuffer,
  texture,
  upscale,
  type Cable,
  type ScaleMode,
} from '../cable/index'
import { add } from '../line/index'
import { draw, group, renderer, sprite, type RendererOptions } from './index'

/** The scenario before's context: ended when the next starts (browsers keep only so many). */
let previous = new AbortController()

function start(width: number, height: number, more = {}) {
  previous.abort()
  previous = new AbortController()
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  const signal = previous.signal
  const gpu = cable.cable(canvas, { signal })
  clear(gpu, [0, 0, 0, 1])
  return { gpu, view: renderer(gpu, { signal, backend: cable, ...more }) }
}

/** Every pixel's red, row by row from the top. */
function reds(gpu: Cable): number[][] {
  const { width, height } = gpu.surface
  const out = new Uint8Array(width * height * 4)
  gpu.gl.readPixels(0, 0, width, height, gpu.gl.RGBA, gpu.gl.UNSIGNED_BYTE, out)
  return Array.from({ length: height }, (_, row) =>
    Array.from(
      { length: width },
      (_, x) => out[((height - 1 - row) * width + x) * 4]!,
    ),
  )
}

const white = (gpu: Cable) =>
  texture(gpu, new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1))

/** `size` × `size` texels, white and black in turn as a checkerboard. */
function checker(gpu: Cable, size: number, scaleMode: ScaleMode = 'nearest') {
  const data = new Uint8ClampedArray(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const on = ((i % size) + Math.floor(i / size)) % 2 === 0 ? 255 : 0
    data.set([on, on, on, 255], i * 4)
  }
  return texture(gpu, new ImageData(data, size, size), { scaleMode })
}

/** The test picture: a 16 × 16 sprite, a one-pixel checker in its top half, a diagonal under it. */
function pixelArt(gpu: Cable, scaleMode: ScaleMode) {
  const data = new Uint8ClampedArray(16 * 16 * 4)
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const checkered = y < 8 && (x + y) % 2 === 0
      const diagonal = y >= 8 && (x === y || x === y - 8)
      const colour = checkered
        ? [250, 220, 90]
        : diagonal
          ? [90, 200, 250]
          : [40, 30, 60]
      data.set([...colour, 255], (y * 16 + x) * 4)
    }
  return texture(gpu, new ImageData(data, 16, 16), { scaleMode })
}

const tenOn35 = { referenceResolution: [10, 10] } as const

;(window as any).pixelPerfectTest = {
  /** A two-texel sprite, linear, at x: its row of reds, rounded or not. */
  rounded([x, roundPixels]: [number, boolean]) {
    const { gpu, view } = start(20, 2, { roundPixels })
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255])
    const pair = texture(gpu, new ImageData(data, 2, 1))
    draw(view, sprite(pair, { x, width: 4, height: 2 }))
    return reds(gpu)[0]
  },
  /** One reference pixel at the scene's corner, zoomed 2 and centred: where it lands. */
  zoomed() {
    const { gpu, view } = start(35, 25, { pixelPerfect: tenOn35 })
    draw(view, sprite(white(gpu), { width: 1, height: 1 }))
    return reds(gpu)
  },
  /** A sprite past the reference area on every side, `cropFrame` cutting it. */
  cropped(cropFrame: string) {
    const pixelPerfect = { ...tenOn35, cropFrame }
    const { gpu, view } = start(35, 25, { pixelPerfect })
    draw(view, sprite(white(gpu), { x: -5, y: -5, width: 20, height: 20 }))
    return reds(gpu)
  },
  /** A checker of reference pixels through stretchFill and `point`. */
  stretched() {
    const pixelPerfect = {
      ...tenOn35,
      cropFrame: 'stretchFill',
      filterMode: 'point',
    }
    const { gpu, view } = start(35, 25, { pixelPerfect })
    draw(view, sprite(checker(gpu, 10), { width: 10, height: 10 }))
    return reds(gpu)
  },
  /** A white sprite past every edge of a 21 × 11 target, through upscaleRenderTexture at zoom 1 (20 × 10 reference): every pixel's red. */
  oddAtZoom1() {
    const pixelPerfect = {
      referenceResolution: [20, 10],
      gridSnapping: 'upscaleRenderTexture',
    } as const
    const { gpu, view } = start(21, 11, { pixelPerfect })
    draw(view, sprite(white(gpu), { x: -5, y: -5, width: 40, height: 30 }))
    return reds(gpu)
  },
  /** The same scene drawn straight and through upscaleRenderTexture (`point`): both canvases. */
  upscaled() {
    const scene = (gpu: Cable) => {
      const stage = group()
      add(stage, sprite(checker(gpu, 10), { width: 10, height: 10 }), {
        signal: previous.signal,
      })
      add(stage, sprite(white(gpu), { x: -2, y: 3, width: 3, height: 2 }), {
        signal: previous.signal,
      })
      return stage
    }
    const drawn = (more: Partial<RendererOptions<Cable>>) => {
      const { gpu, view } = start(35, 25, more)
      draw(view, scene(gpu))
      return reds(gpu)
    }
    const straight = drawn({ pixelPerfect: tenOn35 })
    const pixelPerfect = {
      ...tenOn35,
      gridSnapping: 'upscaleRenderTexture',
      filterMode: 'point',
    } as const
    return [straight, drawn({ pixelPerfect })]
  },
  /**
   * For a person to look at: the 16 × 16 test sprite at 2.5× with
   * nearest, linear and sharp, then through pixelPerfect stretchFill
   * retroAA (16 × 16 reference on 40 × 40), side by side, shown 4× big.
   */
  picture() {
    const { gpu, view } = start(4 * 40 + 5 * 4, 48)
    clear(gpu, [0.08, 0.08, 0.1, 1])
    const modes: ScaleMode[] = ['nearest', 'linear', 'sharp']
    modes.forEach((mode, i) =>
      draw(
        view,
        sprite(pixelArt(gpu, mode), {
          x: 4 + i * 44,
          y: 4,
          width: 40,
          height: 40,
        }),
      ),
    )
    const pixelPerfect = {
      referenceResolution: [16, 16],
      cropFrame: 'stretchFill',
    } as const
    const perfect = renderer(gpu, {
      signal: previous.signal,
      backend: cable,
      pixelPerfect,
    })
    const panel = framebuffer(gpu, { width: 40, height: 40 })
    clear(gpu, [0, 0, 0, 1], { target: panel })
    draw(perfect, sprite(pixelArt(gpu, 'nearest'), { width: 16, height: 16 }), {
      target: panel,
    })
    const rect = { x: 4 + 3 * 44, y: 4, width: 40, height: 40 }
    upscale(gpu, {
      input: panel.texture,
      area: rect,
      rect,
      filterMode: 'point',
    }) // copied 1:1 onto the canvas
    const canvas = gpu.surface as HTMLCanvasElement
    Object.assign(canvas.style, {
      width: `${canvas.width * 4}px`,
      imageRendering: 'pixelated',
    })
    document.body.append(canvas)
    return true
  },
}
