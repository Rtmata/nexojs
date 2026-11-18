/** splitText in a real engine: the characters drawn apart look as the whole text did. */
import * as cable from '../cable/index'
import { clear, readPixels } from '../cable/index'
import { add } from '../line/index'
import { draw, renderer, splitText, text } from './index'

const life = { signal: new AbortController().signal }

;(window as any).splitTest = {
  /** How many pixels are lit in the whole text, and how many lit in one have nothing lit near them in the other. */
  sameAsWhole() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 120, height: 80 })
    const gpu = cable.cable(canvas, life)
    const view = renderer(gpu, { ...life, backend: cable })
    const make = () =>
      text('██ █\n█ ██', {
        fontFamily: 'monospace',
        fontSize: 20,
        fill: 0xffffff,
        align: 'right',
        anchor: [0.5, 0.5],
        x: 60,
        y: 40,
      })
    const shown = (node: Parameters<typeof draw>[1]) => {
      clear(gpu, [0, 0, 0, 1])
      draw(view, node)
      return readPixels(gpu)
    }
    const whole = shown(make())
    const parts = shown(
      splitText(make(), {
        add,
        ...life,
        charAnchor: [0.5, 0.5],
        lineAnchor: [1, 1],
      }).group,
    )
    // a lit pixel of one with nothing lit within a pixel of it in the other: a part out of place, not an edge rounded
    const at = (pixels: Uint8Array, x: number, y: number) =>
      x < 0 || y < 0 || x >= 120 || y >= 80 ? 0 : pixels[(y * 120 + x) * 4]!
    const near = (pixels: Uint8Array, x: number, y: number) =>
      [-1, 0, 1].some((dx) =>
        [-1, 0, 1].some((dy) => at(pixels, x + dx, y + dy) > 64),
      )
    let [lit, differ] = [0, 0]
    for (let y = 0; y < 80; y++)
      for (let x = 0; x < 120; x++) {
        if (at(whole, x, y) > 192) lit++
        if (at(whole, x, y) > 192 && !near(parts, x, y)) differ++
        if (at(parts, x, y) > 192 && !near(whole, x, y)) differ++
      }
    return { lit, differ }
  },
  /** The resolution each character of a text painted at 2 is painted at. */
  partsResolution() {
    const node = text('ab c', { resolution: 2 })
    return splitText(node, { add, ...life }).chars.map((c) => c.resolution)
  },
}
