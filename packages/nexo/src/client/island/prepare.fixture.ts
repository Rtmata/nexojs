/** prepare in a real engine: a text's texture and filters' shaders made ahead, and nothing drawn by it. */
import * as cable from '../cable/index'
import { clear, readPixels, texture } from '../cable/index'
import { blur, glow } from '../glass/index'
import { add } from '../line/index'
import {
  draw,
  group,
  prepare,
  prepareInSteps,
  renderer,
  sprite,
  text,
  tiling,
} from './index'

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
  /**
   * Sprites through filters, a soft mask and an advanced blend mode,
   * prepared, then drawn: programs the GPU linked during each.
   */
  filtersAhead() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 20, height: 20 })
    const gpu = cable.cable(canvas, life)
    const view = renderer(gpu, { ...life, backend: cable })
    const counted = { programs: 0 }
    const link = gpu.gl.createProgram.bind(gpu.gl)
    gpu.gl.createProgram = () => (counted.programs++, link())
    const white = texture(
      gpu,
      new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1),
    )
    const stage = group()
    add(stage, sprite(white, { filters: [blur(), glow()] }), life)
    add(stage, sprite(white, { x: 8, blendMode: 'overlay' }), life)
    add(
      stage,
      sprite(white, { y: 8, mask: { node: sprite(white), soft: true } }),
      life,
    )
    prepare(view, stage)
    const afterPrepare = counted.programs
    draw(view, stage)
    return { afterPrepare, newInDraw: counted.programs - afterPrepare }
  },
  /** A tiling of a frame, drawn apart by cable's `renderTiling`, prepared, then drawn: programs the GPU linked during each. */
  tilingAhead() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 20, height: 20 })
    const gpu = cable.cable(canvas, life)
    const view = renderer(gpu, { ...life, backend: cable })
    const counted = { programs: 0 }
    const link = gpu.gl.createProgram.bind(gpu.gl)
    gpu.gl.createProgram = () => (counted.programs++, link())
    const white = texture(
      gpu,
      new ImageData(new Uint8ClampedArray(2 * 2 * 4).fill(255), 2, 2),
    )
    const floor = tiling(white, { frame: [0, 0, 1, 1], width: 8, height: 8 })
    prepare(view, floor)
    const afterPrepare = counted.programs
    draw(view, floor)
    return { afterPrepare, newInDraw: counted.programs - afterPrepare }
  },
  /**
   * Texts, one off the canvas and one faded out, filtered sprites and a
   * tiling of a frame, prepared a step at a time: steps taken, then
   * textures made and programs linked by the draw after.
   */
  stepsAhead() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 20, height: 20 })
    const gpu = cable.cable(canvas, life)
    const counted = { textures: 0, programs: 0 }
    const backend = {
      ...cable,
      texture: (...args: Parameters<typeof cable.texture>) => (
        counted.textures++,
        cable.texture(...args)
      ),
    }
    const view = renderer(gpu, { ...life, backend })
    const link = gpu.gl.createProgram.bind(gpu.gl)
    gpu.gl.createProgram = () => (counted.programs++, link())
    const white = texture(
      gpu,
      new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1),
    )
    const stage = group()
    add(stage, text('Hi', { fill: 'white', cullable: true, x: 500 }), life)
    add(stage, text('Yo', { fill: 'white', alpha: 0 }), life)
    add(stage, sprite(white, { filters: [blur(), glow()] }), life)
    add(stage, sprite(white, { x: 8, blendMode: 'overlay' }), life)
    add(stage, tiling(white, { frame: [0, 0, 1, 1], y: 8, width: 8 }), life)
    const job = prepareInSteps(view, stage)
    let steps = 0
    while (!job.done) {
      job.step({ ms: 0 })
      steps++
    }
    const before = { ...counted }
    draw(view, stage)
    return {
      steps,
      newTextures: counted.textures - before.textures,
      newPrograms: counted.programs - before.programs,
    }
  },
}
