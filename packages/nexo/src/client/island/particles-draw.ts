import type { Handle, Quad } from './backend'
import type { Frame } from '../line/nodes'
import type { Matrix } from './matrix'
import {
  PROPERTY_COLUMNS,
  type ParticleProperties,
  type Particles,
} from './particles'
import { batchFor, counted, drawActive, type Drawing } from './renderer'
import { premultipliedTint, type Tint } from './tint'

/**
 * The particles in one draw call of their own, after what is batched
 * before them (so the order holds): the backend works out each quad's
 * corners from the columns, on the GPU. Dynamic columns are copied on
 * every draw, the rest when `staticVersion` moved since this renderer
 * copied them. While a filter measures the container, each particle's
 * quad is worked out here instead, to grow what is measured.
 */
export function drawParticles(
  view: Drawing,
  node: Particles,
  world: Matrix,
  tint: Tint,
): void {
  if (tint[3] <= 0 || node.count === 0) return
  // the GPU places each quad by its frame's size alone, upright: drawn, a trimmed or turned one would land out of place
  const { frames } = node
  if (!upright(frames))
    throw trimmedFrame(frames.findIndex((frame) => frame.length > 4))
  if (view.measuring) {
    // what a filter must cover: each visible particle's quad, as the GPU will place it
    const batch = batchFor(view, 'plain')
    for (let i = 0; i < node.count; i++)
      if (node.columns.alpha[i]! > 0)
        view.backend.addQuad(batch, node.texture, {
          corners: particleCorners(node, i, world),
        })
    return
  }
  let made = view.made.get(node) as Made | undefined
  if (!made) {
    // this container's own buffers in this renderer, made on its first draw and freed by `release` or with the renderer
    const life = new AbortController()
    const signal = AbortSignal.any([view.signal, life.signal])
    const options = { capacity: node.capacity, signal }
    const buffers = view.backend.particleBuffers(view.gpu, options)
    counted(view, 'particleBuffers', signal)
    made = { buffers, staticVersion: -1, life } // nothing copied yet
    view.made.set(node, made)
  }
  const staticChanged = made.staticVersion !== node.staticVersion
  const upload = GROUPS.filter(
    (group) => staticChanged || node.dynamicProperties[group],
  ).flatMap((group) => PROPERTY_COLUMNS[group])
  if (upload.includes('frame')) {
    // every particle's frame is in the list: past it, the GPU would read nothing and say nothing
    const { frame } = node.columns
    for (let i = 0; i < node.count; i++)
      if (frame[i]! >= node.frames.length) throw pastFrames(node, i)
  }
  drawActive(view) // what is batched before the particles draws first
  view.active = null
  view.backend.drawParticles(made.buffers, node.texture, {
    columns: node.columns,
    count: node.count,
    upload,
    frames,
    matrix: world,
    tint: premultipliedTint(tint), // times each particle's own tint and alpha, on the GPU
    target: view.target,
    blend: view.wanted.blend,
    stencil: view.wanted.stencil,
    pixelGrid: view.grid,
  })
  made.staticVersion = node.staticVersion
}

/** A container's buffers in one renderer, the `staticVersion` they hold, and their life. */
interface Made {
  readonly buffers: Handle<'particles'>
  staticVersion: number
  readonly life: AbortController
}

const GROUPS = Object.keys(PROPERTY_COLUMNS) as (keyof ParticleProperties)[]

const pastFrames = (node: Particles, i: number) =>
  new RangeError(
    `island: particle ${i} shows frame ${node.columns.frame[i]}, but there are ${node.frames.length} frames`,
  )

const trimmedFrame = (index: number) =>
  new Error(
    `island: particles' frame ${index} is trimmed or turned; particles draw whole, upright frames: pack their atlas without trimming or rotation`,
  )

/**
 * Particle `i`'s quad, as the backend's shader places it: its frame's
 * size scaled, around its anchor, turned, at its x, y, then through
 * `world`. Top-left, top-right, bottom-right, bottom-left, as
 * `[x0, y0, … x3, y3]` in target pixels.
 */
export function particleCorners(
  node: Particles,
  i: number,
  [a, b, c, d, tx, ty]: Matrix,
): Quad['corners'] {
  const { x, y, rotation, scaleX, scaleY, anchorX, anchorY } = node.columns
  const cut = node.frames[node.columns.frame[i]!]
  if (!cut) throw pastFrames(node, i)
  if (cut.length > 4) throw trimmedFrame(node.columns.frame[i]!)
  const r = node.texture.resolution ?? 1 // the frame is in the texture's pixels
  const [w, h] = [(cut[2] / r) * scaleX[i]!, (cut[3] / r) * scaleY[i]!]
  const [left, top] = [-anchorX[i]! * w, -anchorY[i]! * h]
  const [cos, sin] = [Math.cos(rotation[i]!), Math.sin(rotation[i]!)]
  const corners: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ] = [0, 0, 0, 0, 0, 0, 0, 0]
  for (let k = 0; k < 4; k++) {
    const lx = k === 1 || k === 2 ? left + w : left
    const ly = k >= 2 ? top + h : top
    const sx = x[i]! + lx * cos - ly * sin
    const sy = y[i]! + lx * sin + ly * cos
    corners[k * 2] = a * sx + c * sy + tx
    corners[k * 2 + 1] = b * sx + d * sy + ty
  }
  return corners
}

/** Whether every frame is `[x, y, width, height]`: none trimmed or turned, as particles draw them. */
function upright(
  frames: readonly Frame[],
): frames is readonly (readonly [number, number, number, number])[] {
  return frames.every((frame) => frame.length === 4)
}
