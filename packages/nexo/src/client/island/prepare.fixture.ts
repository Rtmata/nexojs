/** prepare in a real engine: a text's texture made ahead, and nothing drawn by it. */
import * as cable from '../cable/index'
import { clear, readPixels } from '../cable/index'
import { add } from '../line/index'
import { draw, group, prepare, renderer, text } from './index'

const life = { signal: new AbortController().signal }

;(window as any).prepareTest = {
  /** A text off the canvas, prepared, then drawn: textures made by each, and whether the canvas changed. */
  textAhead() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 20, height: 20 })
    const gpu = cable.cable(canvas, life)
    const counted = { textures: 0 }
    const backend = {
      ...cable,
      texture: (...args: Parameters<typeof cable.texture>) => (
        counted.textures++,
        cable.texture(...args)
      ),
    }
    const view = renderer(gpu, { ...life, backend })
    const stage = group()
    add(stage, text('Hi', { fill: 'white', cullable: true, x: 500 }), life)
    add(stage, text('Yo', { fill: 'white' }), life)
    clear(gpu, [0, 0, 0, 1])
    prepare(view, stage)
    const afterPrepare = counted.textures
    const untouched = readPixels(gpu).every(
      (v, i) => v === (i % 4 === 3 ? 255 : 0),
    )
    draw(view, stage)
    return { afterPrepare, afterDraw: counted.textures, untouched }
  },
}
