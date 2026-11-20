import type { HitArea } from '../line/nodes'
import type { Renderer } from './renderer'
import { screenOf } from './screen'

/**
 * Shapes a node's `hitArea` can be, as Pixi's `Rectangle`, `Circle`,
 * `Ellipse`, `Polygon` and `RoundedRectangle`: plain data that says what
 * it is, with a `contains` that reads its fields on every test (change
 * `width` and the next pointer sees it). In the node's own space. A point
 * on an edge is in as the GPU paints a pixel there, by the top-left rule
 * island's hit test follows: a left or top edge in, a right or bottom
 * one out.
 *
 *   button.hitArea = hitCircle(0, 0, 40)
 */

export interface HitRect extends HitArea {
  readonly kind: 'rect'
  x: number
  y: number
  width: number
  height: number
}

/** A rectangle from its top left corner: `x` up to, not including, `x + width`; the same down. */
export function hitRect(
  x: number,
  y: number,
  width: number,
  height: number,
): HitRect {
  const area: HitRect = {
    kind: 'rect',
    ...{ x, y, width, height },
    contains: (px, py) =>
      px >= area.x &&
      px < area.x + area.width &&
      py >= area.y &&
      py < area.y + area.height,
  }
  return area
}

export interface HitCircle extends HitArea {
  readonly kind: 'circle'
  x: number
  y: number
  radius: number
}

/** A circle around (x, y). */
export function hitCircle(x: number, y: number, radius: number): HitCircle {
  const area: HitCircle = {
    kind: 'circle',
    ...{ x, y, radius },
    contains: (px, py) =>
      inOval((px - area.x) / area.radius, (py - area.y) / area.radius),
  }
  return area
}

export interface HitEllipse extends HitArea {
  readonly kind: 'ellipse'
  x: number
  y: number
  halfWidth: number
  halfHeight: number
}

/** An ellipse around (x, y), `halfWidth` to each side and `halfHeight` up and down, as Pixi's. */
export function hitEllipse(
  x: number,
  y: number,
  halfWidth: number,
  halfHeight: number,
): HitEllipse {
  const area: HitEllipse = {
    kind: 'ellipse',
    ...{ x, y, halfWidth, halfHeight },
    contains: (px, py) =>
      inOval((px - area.x) / area.halfWidth, (py - area.y) / area.halfHeight),
  }
  return area
}

export interface HitPoly extends HitArea {
  readonly kind: 'poly'
  /** `[x0, y0, x1, y1, …]`, closed back to the first. */
  points: number[]
}

/**
 * A polygon through `points` (`[x0, y0, x1, y1, …]`), closed: a point is
 * in where a ray to its right crosses its edges an odd number of times,
 * so a part it goes round twice is a hole, as Pixi's.
 */
export function hitPoly(points: number[]): HitPoly {
  const area: HitPoly = {
    kind: 'poly',
    points,
    contains: (px, py) => {
      const p = area.points
      let inside = false
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const [xi, yi, xj, yj] = [p[i]!, p[i + 1]!, p[j]!, p[j + 1]!]
        // an edge the ray crosses: one end above the point's row, the other on or below it (so a top edge counts, a bottom one doesn't), crossed right of the point (so a left edge counts, a right one doesn't)
        if (
          yi > py !== yj > py &&
          px < ((xj - xi) * (py - yi)) / (yj - yi) + xi
        )
          inside = !inside
      }
      return inside
    },
  }
  return area
}

export interface HitRoundRect extends HitArea {
  readonly kind: 'roundRect'
  x: number
  y: number
  width: number
  height: number
  radius: number
}

/** A rectangle whose corners are quarter circles of `radius`, as `hitRect` places it. */
export function hitRoundRect(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): HitRoundRect {
  const area: HitRoundRect = {
    kind: 'roundRect',
    ...{ x, y, width, height, radius },
    contains: (px, py) => {
      const { x, y, width, height } = area
      const r = Math.max(0, Math.min(area.radius, width / 2, height / 2))
      if (px < x || px >= x + width || py < y || py >= y + height) return false
      // in a corner's square: the corner's circle says
      const cx = px < x + r ? x + r : px >= x + width - r ? x + width - r : px
      const cy = py < y + r ? y + r : py >= y + height - r ? y + height - r : py
      if (cx === px || cy === py || r === 0) return true
      return inOval((px - cx) / r, (py - cy) / r)
    },
  }
  return area
}

/**
 * The renderer's whole screen in the scene's pixels, read on every test
 * (`screenOf`): it follows a resize, as Pixi's `app.screen` does as a
 * hitArea. What a stage that answers clicks anywhere takes.
 *
 *   stage.hitArea = screenArea(view)
 */
export function screenArea(renderer: Renderer): HitArea & {
  readonly kind: 'screen'
} {
  return {
    kind: 'screen',
    contains: (px, py) => {
      const { width, height } = screenOf(renderer)
      return px >= 0 && px < width && py >= 0 && py < height
    },
  }
}

/**
 * Whether (u, v) is in the unit circle, by the top-left rule on its rim:
 * on it, in where the rim faces left (u < 0), or, where it is upright,
 * up (v < 0): the side a point nudged right, or down, falls inside.
 */
function inOval(u: number, v: number): boolean {
  const f = u * u + v * v - 1
  if (f !== 0) return f < 0
  return u !== 0 ? u < 0 : v < 0
}
