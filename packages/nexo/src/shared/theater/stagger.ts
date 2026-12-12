/**
 * A delay per element of a list: its place in the list, and the list's
 * size. `stagger` makes one; any function of this shape works as `delay`.
 */
export type StaggerDelay = (index: number, count: number) => number

/** Where the stagger starts counting from. */
export type StaggerFrom = 'first' | 'last' | 'center' | 'edges' | number

/** Columns and rows of a list laid out as a grid, in reading order. */
export type StaggerGrid = readonly [columns: number, rows: number]

interface CommonOptions {
  /** Added to every delay, in ms. */
  start?: number
}

/** A list in a line: places counted along it. */
interface LineOptions extends CommonOptions {
  /** Which element goes first. `first` by default. */
  from?: StaggerFrom
  grid?: undefined
  axis?: undefined
}

/** A list laid out as a grid: places measured as the distance between cells. */
interface GridOptions extends CommonOptions {
  /** Which cell goes first. `first` by default. */
  from?: Exclude<StaggerFrom, 'edges'>
  /** The list as a grid of `[columns, rows]`, filled in reading order. */
  grid: StaggerGrid
  /** Only the distance across columns (`x`) or across rows (`y`); both, straight, without it. */
  axis?: 'x' | 'y'
}

export type StaggerOptions = LineOptions | GridOptions

/**
 * Each element of a list starts `each` ms after the one before it,
 * counting from `from`. Pass it as `delay` to an animation of a list.
 * With `grid: [columns, rows]` the list is a grid in reading order, and
 * each cell waits `each` ms per cell of distance from `from`, straight
 * across, or along one `axis` (anime.js's grid stagger; an axis here
 * counts cells either way, so no delay is negative).
 *
 *   animate(covers, { opacity: [0, 1] }, { delay: stagger(50, { from: 'center' }) })
 *   animate(tiles, { scale: [0, 1] }, { delay: stagger(30, { grid: [8, 4], from: 'center' }) })
 */
/* @__NO_SIDE_EFFECTS__ */
export function stagger(
  each: number,
  options: StaggerOptions = {},
): StaggerDelay {
  const from = options.from ?? 'first'
  const start = options.start ?? 0
  if (!options.grid) {
    if (options.axis !== undefined)
      throw new Error(
        'theater: stagger: axis measures across a grid; give grid: [columns, rows]',
      )
    return (index, count) => start + each * distance(index, count, from)
  }
  if (from === 'edges')
    throw new Error(
      "theater: stagger: from 'edges' has no place on a grid; write 'first', 'last', 'center' or an index",
    )
  const { grid, axis } = options
  const [columns, rows] = grid
  const isCount = (n: number) => Number.isInteger(n) && n >= 1
  if (!isCount(columns) || !isCount(rows))
    throw new Error(
      `theater: stagger: grid is [${columns}, ${rows}]; write [columns, rows], each a whole number from 1`,
    )
  const cells = columns * rows
  if (
    typeof from === 'number' &&
    !(Number.isInteger(from) && from >= 0 && from < cells)
  )
    throw new Error(
      `theater: stagger: from ${from} is not a cell of a ${columns} × ${rows} grid; write an index from 0 to ${cells - 1}`,
    )
  return (index, count) =>
    start + each * gridDistance(index, count, grid, from, axis)
}

/** How many places from where the stagger starts. */
function distance(index: number, count: number, from: StaggerFrom): number {
  const last = count - 1
  if (typeof from === 'number') return Math.abs(index - from)
  if (from === 'last') return last - index
  if (from === 'center') return Math.abs(index - last / 2)
  if (from === 'edges') return Math.min(index, last - index)
  return index
}

/**
 * How many cells from where the stagger starts: straight, or along one
 * axis. `last` is the list's last element, which a grid it doesn't fill
 * has before its last cell.
 */
function gridDistance(
  index: number,
  count: number,
  [columns, rows]: StaggerGrid,
  from: Exclude<StaggerFrom, 'edges'>,
  axis: 'x' | 'y' | undefined,
): number {
  const cell = (i: number) => [i % columns, Math.floor(i / columns)] as const
  const [fromX, fromY] =
    from === 'center'
      ? [(columns - 1) / 2, (rows - 1) / 2]
      : cell(from === 'first' ? 0 : from === 'last' ? count - 1 : from)
  const [x, y] = cell(index)
  const [dx, dy] = [Math.abs(x - fromX), Math.abs(y - fromY)]
  if (axis === 'x') return dx
  if (axis === 'y') return dy
  return Math.hypot(dx, dy)
}
