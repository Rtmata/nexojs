/** cacheAsTexture in a real engine: what the canvas shows, read back with cable's readPixels. */
import * as cable from '../cable/index'
import { clear, readPixels, texture } from '../cable/index'
import { add } from '../line/index'
import { draw, group, renderer, sprite, updateCacheTexture } from './index'

const life = { signal: new AbortController().signal }
const RED = [255, 0, 0, 255]
const BLUE = [0, 0, 255, 255]

function start() {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 20, height: 20 })
  const gpu = cable.cable(canvas, life)
  return { gpu, view: renderer(gpu, { ...life, backend: cable }) }
}

const solid = (gpu: any, rgba: number[]) =>
  texture(gpu, new ImageData(new Uint8ClampedArray(rgba), 1, 1))

/** The first and last rows' first pixels of the canvas, top row first. */
function ends(gpu: any) {
  const pixels = readPixels(gpu)
  const last = pixels.length - 20 * 4
  return [[...pixels.slice(0, 4)], [...pixels.slice(last, last + 4)]]
}

;(window as any).cacheTest = {
  /** Red over blue, cached, drawn twice: upright both times; a change inside shows after updateCacheTexture. */
  upright() {
    const { gpu, view } = start()
    const both = group({ cacheAsTexture: {} })
    const top = sprite(solid(gpu, RED), { width: 20, height: 10 })
    add(both, top, life)
    add(both, sprite(solid(gpu, BLUE), { y: 10, width: 20, height: 10 }), life)
    const shown = () => {
      clear(gpu, [0, 0, 0, 1])
      draw(view, both)
      return ends(gpu)
    }
    const first = shown()
    const again = shown()
    top.alpha = 0
    const stale = shown()
    updateCacheTexture(both)
    return { first, again, stale, updated: shown() }
  },
  /** Its alpha fades the whole picture once, where two overlapping halves would each fade. */
  alphaOnce() {
    const { gpu, view } = start()
    const both = group({ cacheAsTexture: {}, alpha: 0.5 })
    add(both, sprite(solid(gpu, RED), { width: 20, height: 20 }), life)
    add(both, sprite(solid(gpu, BLUE), { width: 20, height: 20 }), life)
    clear(gpu, [0, 0, 0, 0])
    draw(view, both)
    return ends(gpu)[0]
  },
}
