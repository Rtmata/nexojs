import type { TextureLike } from './backend'
import { COMMON, type Common } from './nodes'

/** A grid made by `bendable`: how it was cut, so `pinCorners` knows its points. */
export interface Grid {
  readonly columns: number
  readonly rows: number
}

/** A bendable's size: its area and how many cells across and down. */
type GridSize = { width: number; height: number; columns: number; rows: number }

/**
 * Own triangles with a texture, as plain data in the node's pixels.
 * `positions` may change every frame (waves, a flag); `indices`, when
 * given, say which three points make each triangle.
 */
export interface Triangles extends Common {
  readonly kind: 'triangles'
  texture: TextureLike
  positions: number[]
  uvs: number[]
  indices?: number[]
  /** Set by `bendable`: the grid the points form. */
  readonly grid?: Grid
}

/** A texture stretched along a path, rebuilt from `points` each draw. */
export interface PathStrip extends Common {
  readonly kind: 'pathStrip'
  texture: TextureLike
  /** The path, `[x0, y0, x1, y1, …]` in the node's pixels: change it and the strip follows. */
  points: number[]
  /** Across the path, in the node's pixels: the texture's height by default. */
  width: number
}

/**
 * Own triangles with a texture: every three points one, or as `indices`
 * say. `uvs` from 0 to 1, one pair per point.
 *
 *   const shard = triangles(image, { positions: [0, 0, 50, 0, 25, 40], uvs: [0, 0, 1, 0, 0.5, 1] })
 */
export function triangles(
  texture: TextureLike,
  options: TrianglePoints & Partial<Common>,
): Triangles {
  const { positions, uvs, indices, ...fields } = options
  const mesh = { positions, uvs, indices }
  checkTrianglePoints(mesh)
  return { ...COMMON(), ...fields, ...mesh, kind: 'triangles', texture }
}

/**
 * A grid of `columns × rows` cells over `width × height`, its points in
 * `positions` to move as you like: waves, a flag, water. `pinCorners`
 * puts it on four corners with perspective.
 *
 *   const flag = bendable(cloth, { width: 200, height: 120, columns: 20, rows: 12 })
 */
export function bendable(
  texture: TextureLike,
  options: GridSize & Partial<Common>,
): Triangles {
  const { width, height, columns, rows, ...fields } = options
  const size = { width, height, columns, rows }
  const grid = checkedGrid(size)
  const made = { ...gridPoints(size, grid), indices: gridIndices(grid) }
  return { ...COMMON(), ...fields, ...made, grid, kind: 'triangles', texture }
}

/**
 * A texture stretched along `points`, `width` across (the texture's
 * height by default): a trail, a rope, a ribbon. Its texture runs from
 * point to point, an equal share each however far apart, as Pixi's
 * rope: a trail of past positions shows it by age. Change `points` and
 * the strip follows on the next draw.
 *
 *   const trail = alongPath(streak, [0, 0, 40, 10, 80, 0])
 */
export function alongPath(
  texture: TextureLike,
  points: number[],
  options: { width?: number } & Partial<Common> = {},
): PathStrip {
  const { width = texture.height / (texture.resolution ?? 1), ...fields } =
    options
  return { ...COMMON(), ...fields, points, width, kind: 'pathStrip', texture }
}

/** A mesh's points, uvs and indices, as `triangles` takes them. */
type TrianglePoints = { positions: number[]; uvs: number[]; indices?: number[] }

function checkTrianglePoints(mesh: TrianglePoints): void {
  const points = mesh.positions.length / 2
  if (mesh.positions.length % 2) throw new Error(ODD)
  if (mesh.uvs.length !== mesh.positions.length)
    throw new Error(
      `island: ${points} points need ${points} uv pairs, and ${mesh.uvs.length / 2} were given`,
    )
  checkIndices(mesh, points)
}

const ODD = 'island: positions are x, y pairs; an odd count is missing a number'

function checkIndices(mesh: TrianglePoints, points: number): void {
  const count = mesh.indices?.length ?? points
  if (count % 3)
    throw new Error(
      `island: triangles take points three by three; ${count} isn't a multiple of 3`,
    )
  const outside = (i: number) => !Number.isInteger(i) || i < 0 || i >= points
  if (mesh.indices?.some(outside))
    throw new Error(`island: an index points past the ${points} points`)
}

function checkedGrid(size: { columns: number; rows: number }): Grid {
  const { columns, rows } = size
  if ([columns, rows].every((n) => Number.isInteger(n) && n >= 1))
    return { columns, rows }
  throw new RangeError(
    `island: a grid is whole columns and rows from 1; ${columns} × ${rows} isn't`,
  )
}

/** `(columns + 1) × (rows + 1)` points, row by row, and the texture spread over them. */
function gridPoints(size: { width: number; height: number }, grid: Grid) {
  const [positions, uvs] = [[] as number[], [] as number[]]
  for (let row = 0; row <= grid.rows; row++)
    for (let column = 0; column <= grid.columns; column++) {
      const [u, v] = [column / grid.columns, row / grid.rows]
      positions.push(u * size.width, v * size.height)
      uvs.push(u, v)
    }
  return { positions, uvs }
}

/** Two triangles per cell, cut from top right to bottom left as Pixi's PlaneGeometry: top-left, top-right, bottom-left / top-right, bottom-right, bottom-left. */
function gridIndices(grid: Grid): number[] {
  const indices: number[] = []
  for (let row = 0; row < grid.rows; row++)
    for (let column = 0; column < grid.columns; column++)
      indices.push(...cell(grid, column, row))
  return indices
}

/** One cell's two triangles, its diagonal from top right to bottom left (Pixi's): a bent grid stretches its texture as Pixi's does. */
function cell(grid: Grid, column: number, row: number): number[] {
  const at = (c: number, r: number) => r * (grid.columns + 1) + c
  const [a, b, c, d] = [
    at(column, row),
    at(column + 1, row),
    at(column + 1, row + 1),
    at(column, row + 1),
  ]
  return [a, b, d, b, c, d]
}
