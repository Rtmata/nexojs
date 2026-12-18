import type { PathStrip, Triangles } from './triangles'

/** Flat triangles ready for the backend: positions and uvs, three points each. */
export interface FlatTriangles {
  readonly positions: number[]
  readonly uvs: number[]
}

/**
 * A path strip as triangles: two points per path point, half the width
 * to each side of the path's direction there; u runs 0 → 1 from point
 * to point (point i of n at i / (n − 1), however far apart, as Pixi's
 * rope), v is 0 on the left side and 1 on the right. A trail whose
 * points are past moments shows its texture by age, as Pixi's does.
 */
export function stripOf(node: PathStrip): FlatTriangles {
  const count = node.points.length / 2
  if (count < 2) return { positions: [], uvs: [] }
  const sides = sidesOf(node.points, node.width / 2)
  const along = Array.from({ length: count }, (_, i) => i / (count - 1))
  return segments(sides, along, count)
}

/** Left and right points for each path point: the normal of its segments, averaged at a corner. */
function sidesOf(points: readonly number[], half: number): number[] {
  const out: number[] = []
  const count = points.length / 2
  for (let i = 0; i < count; i++) {
    const [nx, ny] = normalAt(points, i, count)
    const [x, y] = [points[i * 2]!, points[i * 2 + 1]!]
    out.push(x + nx * half, y + ny * half, x - nx * half, y - ny * half)
  }
  return out
}

function normalAt(
  points: readonly number[],
  i: number,
  count: number,
): [number, number] {
  const [from, to] = [Math.max(0, i - 1), Math.min(count - 1, i + 1)]
  const dx = points[to * 2]! - points[from * 2]!
  const dy = points[to * 2 + 1]! - points[from * 2 + 1]!
  const length = Math.hypot(dx, dy) || 1
  return [dy / length, -dx / length] // the left of the direction, with y down
}

/** The six points of a segment's two triangles: [point, side] pairs. */
const SEGMENT = [
  [0, 0],
  [0, 1],
  [1, 0],
  [1, 0],
  [0, 1],
  [1, 1],
] as const

/** Two triangles per segment, from left/right point pairs. */
function segments(
  sides: number[],
  along: number[],
  count: number,
): FlatTriangles {
  const [positions, uvs] = [[] as number[], [] as number[]]
  for (let i = 0; i < count - 1; i++)
    for (const [step, side] of SEGMENT) {
      const at = (i + step) * 4 + side * 2
      positions.push(sides[at]!, sides[at + 1]!)
      uvs.push(along[i + step]!, side)
    }
  return { positions, uvs }
}

/** Every triangle's three points in a row: indices expanded, a path strip built. */
export function flat(node: Triangles | PathStrip): FlatTriangles {
  if (node.kind === 'pathStrip') return stripOf(node)
  if (!node.indices) return { positions: node.positions, uvs: node.uvs }
  const [positions, uvs] = [[] as number[], [] as number[]]
  // its fields are yours to change: an index checked when it was made may have changed, or point past points cut since
  const points = Math.min(node.positions.length, node.uvs.length) / 2
  for (const i of node.indices) {
    if (!Number.isInteger(i) || i < 0 || i >= points)
      throw new RangeError(
        `island: a mesh's index ${i} isn't one of its ${points} points; its indices, positions or uvs were changed after it was made`,
      )
    positions.push(node.positions[i * 2]!, node.positions[i * 2 + 1]!)
    uvs.push(node.uvs[i * 2]!, node.uvs[i * 2 + 1]!)
  }
  return { positions, uvs }
}
