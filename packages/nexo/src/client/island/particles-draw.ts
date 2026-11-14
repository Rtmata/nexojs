import type { Matrix } from './matrix'
import type { Particles } from './particles'
import { batchFor, type Drawing } from './renderer'

/**
 * Each particle as a quad of its frame: scaled and turned around its
 * anchor, placed at its x, y, then through the container's transform;
 * its tint and alpha (times the container's) premultiplied.
 */
export function drawParticles(
  view: Drawing,
  node: Particles,
  world: Matrix,
  alpha: number,
): void {
  if (alpha <= 0 || node.count === 0) return
  const { width, height } = node.texture
  const uvs = node.frames.map(([fx, fy, fw, fh]) => [
    fx / width,
    fy / height,
    (fx + fw) / width,
    (fy + fh) / height,
  ])
  const [a, b, c, d, tx, ty] = world
  const { x, y, rotation, scaleX, scaleY } = node.columns
  const { anchorX, anchorY, tint, frame } = node.columns
  const batch = batchFor(view, 'plain')
  for (let i = 0; i < node.count; i++) {
    const shown = alpha * node.columns.alpha[i]!
    if (shown <= 0) continue
    const cut = node.frames[frame[i]!]
    if (!cut)
      throw new RangeError(
        `island: particle ${i} shows frame ${frame[i]}, but there are ${node.frames.length} frames`,
      )
    const corners = new Array<number>(8)
    {
      // the quad around the anchor, scaled and turned, at the particle's place, then through the container
      const [w, h] = [cut[2] * scaleX[i]!, cut[3] * scaleY[i]!]
      const [left, top] = [-anchorX[i]! * w, -anchorY[i]! * h]
      const [cos, sin] = [Math.cos(rotation[i]!), Math.sin(rotation[i]!)]
      const [px, py] = [x[i]!, y[i]!]
      for (let k = 0; k < 4; k++) {
        const lx = k === 1 || k === 2 ? left + w : left
        const ly = k >= 2 ? top + h : top
        const [sx, sy] = [px + lx * cos - ly * sin, py + lx * sin + ly * cos]
        corners[k * 2] = a * sx + c * sy + tx
        corners[k * 2 + 1] = b * sx + d * sy + ty
      }
    }
    const [rgb, k] = [tint[i]!, shown / 255] // premultiplied: each channel times the alpha
    view.backend.addQuad(batch, node.texture, {
      corners,
      uv: uvs[frame[i]!],
      tint: [
        ((rgb >> 16) & 255) * k,
        ((rgb >> 8) & 255) * k,
        (rgb & 255) * k,
        shown,
      ],
    })
  }
}
