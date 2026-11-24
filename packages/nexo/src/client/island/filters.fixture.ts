/** island's filters drawn with cable, pixels read back (y from the top). */
import * as cable from '../cable/index'
import { clear, framebuffer, texture } from '../cable/index'
import {
  alpha,
  blur,
  dropShadow,
  filter,
  outline,
  passthrough,
} from '../glass/index'
import { add } from '../line/index'
import {
  draw,
  fill,
  graphics,
  group,
  poly,
  rect,
  renderer,
  sprite,
} from './index'

const life = { signal: new AbortController().signal }

function start(width = 20, height = 20, antialias = false) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  const signal = new AbortController().signal
  const gpu = cable.cable(canvas, { signal, antialias })
  clear(gpu, [0, 0, 0, 1])
  return { gpu, view: renderer(gpu, { ...life, backend: cable }) }
}

function pixel(gl: WebGL2RenderingContext, x: number, y: number, height = 20) {
  const out = new Uint8Array(4)
  gl.readPixels(x, height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return [...out]
}

const solid = (gpu: any, rgba: number[]) =>
  texture(gpu, new ImageData(new Uint8ClampedArray(rgba), 1, 1))

const HEAD = `in vec2 vTextureCoord;
uniform sampler2D uTexture;
uniform vec4 uInputSize;
out vec4 finalColor;
`

/** Each colour to its opposite, alpha kept. */
const invert = (options = {}) =>
  filter({
    fragment: `${HEAD}void main() {
  vec4 c = texture(uTexture, vTextureCoord);
  finalColor = vec4(c.a - c.rgb, c.a);
}`,
    ...options,
  })

/** What's drawn, moved 4 pixels right: it needs the padding to show. */
const shiftRight = (padding: number) =>
  filter({
    fragment: `${HEAD}void main() {
  finalColor = texture(uTexture, vTextureCoord - vec2(4.0, 0.0) * uInputSize.zw);
}`,
    padding,
  })

const red = (gpu: any, fields = {}) =>
  sprite(solid(gpu, [255, 0, 0, 255]), {
    width: 10,
    height: 10,
    x: 5,
    y: 5,
    ...fields,
  })

;(window as any).filtersTest = {
  /** Inverted inside the sprite; the black around it untouched. */
  inverted() {
    const { gpu, view } = start()
    draw(view, red(gpu, { filters: [invert()] }))
    return [pixel(gpu.gl, 10, 10), pixel(gpu.gl, 1, 1)]
  },
  /** Moved right by 4 into its padding: shown with it, cut without it (at 14; 9 is past the node's left edge). */
  padded(padding: number) {
    const { gpu, view } = start()
    const node = red(gpu, {
      width: 4,
      height: 4,
      x: 8,
      y: 8,
      filters: [shiftRight(padding)],
    })
    draw(view, node)
    return [pixel(gpu.gl, 14, 10)[0], pixel(gpu.gl, 9, 10)[0]]
  },
  /**
   * A white triangle's slanted edge on black, through a passthrough
   * filter (its `antialias` as given, on a surface antialiased or not):
   * how many pixels are grey (between black and white), how many samples
   * a pixel can have here (0 or 1: no multisampling), and whether the
   * surface really is antialiased.
   */
  edge({
    antialias = 'inherit',
    surface = false,
    apart = 'filter',
    into,
    parent,
  }: {
    antialias?: boolean | 'inherit'
    surface?: boolean
    /** What draws the node apart: a filter, an advanced blend mode alone, or a soft mask alone. */
    apart?: 'filter' | 'blend' | 'soft'
    /** Drawn into a framebuffer made with this `antialias`, not onto the surface. */
    into?: boolean
    /** Inside a group whose own filter has this `antialias`. */
    parent?: boolean
  }) {
    const { gpu, view } = start(20, 20, surface)
    const triangle = (fields = {}) => {
      const shape = graphics(fields)
      poly(shape, [0, 0, 20, 0, 0, 13])
      fill(shape, [1, 1, 1, 1])
      return shape
    }
    let slope = triangle({ filters: [passthrough({ antialias })] })
    if (apart === 'blend') slope = triangle({ blendMode: 'difference' }) // white on black stays white
    if (apart === 'soft') {
      slope = graphics({ mask: { node: triangle(), soft: true } })
      rect(slope, 0, 0, 20, 20)
      fill(slope, [1, 1, 1, 1])
    }
    const node =
      parent === undefined
        ? slope
        : group({ filters: [passthrough({ antialias: parent })] })
    if (node !== slope) add(node as ReturnType<typeof group>, slope, life)
    const target =
      into === undefined
        ? undefined
        : framebuffer(gpu, { width: 20, height: 20 }, { antialias: into })
    if (target) clear(gpu, [0, 0, 0, 1], { target })
    draw(view, node, { target })
    if (target?.multisampled) cable.resolveSamples(gpu, target)
    const all = new Uint8Array(20 * 20 * 4)
    if (target) gpu.gl.bindFramebuffer(gpu.gl.FRAMEBUFFER, target.handle)
    gpu.gl.readPixels(0, 0, 20, 20, gpu.gl.RGBA, gpu.gl.UNSIGNED_BYTE, all)
    gpu.gl.bindFramebuffer(gpu.gl.FRAMEBUFFER, null)
    const reds = all.filter((_, i) => i % 4 === 0)
    const grey = reds.filter((red) => red > 20 && red < 235).length
    const samples = gpu.gl.getParameter(gpu.gl.MAX_SAMPLES)
    return { grey, samples, surface: cable.targetAntialias(gpu) }
  },
  /** A mask cuts the filtered node: the left half shows, inverted. */
  masked(antialias = false) {
    const { gpu, view } = start()
    const half = graphics()
    rect(half, 0, 0, 10, 20)
    fill(half, [1, 1, 1, 1])
    const node = red(gpu, {
      x: 0,
      y: 0,
      width: 20,
      height: 20,
      filters: [invert({ antialias })],
      mask: { node: half },
    })
    draw(view, node)
    return [pixel(gpu.gl, 5, 10), pixel(gpu.gl, 15, 10)]
  },
  /** Two white squares overlapping in a group faded by the alpha filter: the overlap no brighter. */
  flattened() {
    const { gpu, view } = start()
    const pair = group({ filters: [alpha({ alpha: 0.5 })] })
    for (const x of [2, 8])
      add(
        pair,
        sprite(solid(gpu, [255, 255, 255, 255]), {
          x,
          y: 2,
          width: 10,
          height: 10,
        }),
        life,
      )
    draw(view, pair)
    return [pixel(gpu.gl, 4, 5)[0], pixel(gpu.gl, 10, 5)[0]]
  },
  /** An inverted group holding an inverted sprite: inverted twice, red again. */
  nested() {
    const { gpu, view } = start()
    const outer = group({ filters: [invert()] })
    add(outer, red(gpu, { filters: [invert()] }), life)
    draw(view, outer)
    return pixel(gpu.gl, 10, 10)
  },
  /**
   * Each pixel of a filtered 10 × 10 sprite at (5, 5) written as where
   * it is in the whole target, red and green: alone, inside a filtered
   * group (its lent target in its parent's), and drawn into a framebuffer.
   */
  wherePixels() {
    const where = () =>
      filter({
        fragment: `in vec2 vTextureCoord;
uniform vec4 uGlobalFrame;
uniform vec4 uInputPixel;
out vec4 finalColor;
void main() {
  vec2 p = uGlobalFrame.xy + floor(vTextureCoord * uInputPixel.xy);
  finalColor = vec4(p / 255.0, 0.0, 1.0);
}`,
      })
    const at = (gl: WebGL2RenderingContext) =>
      [
        [7, 8],
        [14, 5],
      ].map(([x, y]) => pixel(gl, x!, y!).slice(0, 2))
    const alone = start()
    draw(alone.view, red(alone.gpu, { filters: [where()] }))
    const nested = start()
    const outer = group({ filters: [passthrough()], x: 1, y: 2 })
    add(outer, red(nested.gpu, { filters: [where()], x: 4, y: 3 }), life)
    draw(nested.view, outer)
    const into = start()
    const target = framebuffer(into.gpu, { width: 20, height: 20 })
    draw(into.view, red(into.gpu, { filters: [where()] }), { target })
    into.gpu.gl.bindFramebuffer(into.gpu.gl.FRAMEBUFFER, target.handle)
    const inTarget = at(into.gpu.gl)
    into.gpu.gl.bindFramebuffer(into.gpu.gl.FRAMEBUFFER, null)
    return {
      alone: at(alone.gpu.gl),
      nested: at(nested.gpu.gl),
      inTarget,
    }
  },
  /**
   * A group's filter area, 10 × 10 at (5, 5), coloured by a Pixi-style
   * shader from its place on the screen: red left of x 8, blue from it.
   * Scene pixels 6 and 9 of row 10, at `resolution`.
   */
  screenPlaced(resolution: number) {
    const size = 20 * resolution
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: size, height: size })
    const gpu = cable.cable(canvas, { signal: life.signal, antialias: false })
    const view = renderer(gpu, { ...life, backend: cable, resolution })
    const placed = filter({
      fragment: `in vec2 vTextureCoord;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
out vec4 finalColor;
void main() {
  vec2 screen = vTextureCoord * uInputSize.xy + uOutputFrame.xy;
  finalColor = screen.x < 8.0 ? vec4(1.0, 0.0, 0.0, 1.0) : vec4(0.0, 0.0, 1.0, 1.0);
}`,
    })
    draw(view, group({ filterArea: [5, 5, 10, 10], filters: [placed] }))
    const at = (x: number) =>
      pixel(gpu.gl, x * resolution, 10 * resolution, size)
    return [at(6), at(9)]
  },
  /** Drawn into a framebuffer, filters work there too. */
  inTarget() {
    const { gpu, view } = start()
    const target = framebuffer(gpu, { width: 20, height: 20 })
    clear(gpu, [0, 0, 0, 1], { target })
    draw(view, red(gpu, { filters: [invert()] }), { target })
    gpu.gl.bindFramebuffer(gpu.gl.FRAMEBUFFER, target.handle)
    const inside = pixel(gpu.gl, 10, 9) // a target's rows run bottom up: row 9 from the top is 10 from the bottom
    gpu.gl.bindFramebuffer(gpu.gl.FRAMEBUFFER, null)
    return inside
  },
  /**
   * A white 10 × 10 square at (15, 5) of a 40 × 20 scene, through
   * `kind` (an outline 4 thick, a shadow alone 6 to the right, a blur
   * of 4 across), drawn at `resolution` real pixels per scene pixel with the
   * filter at `filterResolution`: the alpha of every real pixel of the
   * row through the square's middle, to measure in scene pixels.
   */
  spread({
    kind,
    resolution,
    filterResolution = 'inherit',
  }: {
    kind: 'outline' | 'shadow' | 'blur'
    resolution: number
    filterResolution?: number | 'inherit'
  }) {
    const [width, height] = [40 * resolution, 20 * resolution]
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width, height })
    const gpu = cable.cable(canvas, { signal: life.signal, antialias: false })
    clear(gpu, [0, 0, 0, 0])
    const view = renderer(gpu, { ...life, backend: cable, resolution })
    const settings = { resolution: filterResolution }
    const filters = {
      outline: () => outline({ thickness: 4, color: 0xffffff, ...settings }),
      shadow: () =>
        dropShadow({
          offset: [6, 0],
          alpha: 1,
          blur: 0,
          shadowOnly: true,
          ...settings,
        }),
      blur: () => blur({ strength: 4, strengthY: 0, ...settings }),
    }
    const square = sprite(solid(gpu, [255, 255, 255, 255]), {
      x: 15,
      y: 5,
      width: 10,
      height: 10,
      filters: [filters[kind]()],
    })
    draw(view, square)
    const row = new Uint8Array(width * 4)
    const y = height - 1 - Math.floor(10 * resolution) // the middle row, counted from the bottom as WebGL reads
    gpu.gl.readPixels(0, y, width, 1, gpu.gl.RGBA, gpu.gl.UNSIGNED_BYTE, row)
    return [...row.filter((_, i) => i % 4 === 3)]
  },
  /** For a person to look at: plain, inverted, shifted into padding, flattened by alpha. */
  picture() {
    const { gpu, view } = start(160, 50)
    const stage = group()
    const square = (x: number, filters: any[]) =>
      sprite(solid(gpu, [230, 60, 40, 255]), {
        x,
        y: 10,
        width: 30,
        height: 30,
        filters,
      })
    add(stage, square(5, []), life)
    add(stage, square(45, [invert()]), life)
    add(stage, square(80, [shiftRight(4)]), life)
    const pair = group({ filters: [alpha({ alpha: 0.5 })] })
    for (const x of [118, 128])
      add(
        pair,
        sprite(solid(gpu, [255, 255, 255, 255]), {
          x,
          y: 10,
          width: 25,
          height: 30,
        }),
        life,
      )
    add(stage, pair, life)
    draw(view, stage)
    document.body.append(gpu.surface as HTMLCanvasElement)
    return true
  },
}
