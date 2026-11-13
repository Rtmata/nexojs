/**
 * Felzenszwalb and Huttenlocher's exact Euclidean distance transform:
 * for every pixel, the squared distance to the nearest pixel where
 * `seed` is 0. A pass over every row, then over every column.
 */
export function squaredDistances(
  seed: Float64Array,
  width: number,
  height: number,
): Float64Array {
  const grid = Float64Array.from(seed)
  const pass = new Pass(Math.max(width, height))
  for (let y = 0; y < height; y++) pass.run(grid, y * width, 1, width)
  for (let x = 0; x < width; x++) pass.run(grid, x, width, height)
  return grid
}

/** The 1D transform along one row or column, its scratch arrays made once. */
class Pass {
  private readonly f: Float64Array
  private readonly v: Int32Array
  private readonly z: Float64Array

  constructor(size: number) {
    this.f = new Float64Array(size)
    this.v = new Int32Array(size)
    this.z = new Float64Array(size + 1)
  }

  /** The `n` cells from `start`, `step` apart, replaced by their distances. */
  run(grid: Float64Array, start: number, step: number, n: number): void {
    for (let q = 0; q < n; q++) this.f[q] = grid[start + q * step]!
    this.envelope(n)
    let k = 0
    for (let q = 0; q < n; q++) {
      while (this.z[k + 1]! < q) k++
      grid[start + q * step] = (q - this.v[k]!) ** 2 + this.f[this.v[k]!]!
    }
  }

  /** The lower envelope of the parabolas rooted at each cell. */
  private envelope(n: number): void {
    let k = 0
    this.v[0] = 0
    ;[this.z[0], this.z[1]] = [-Infinity, Infinity]
    for (let q = 1; q < n; q++) {
      let s = this.meet(q, this.v[k]!)
      while (s <= this.z[k]!) s = this.meet(q, this.v[--k]!)
      ;[this.v[++k], this.z[k], this.z[k + 1]] = [q, s, Infinity]
    }
  }

  /** Where the parabolas of cells `q` and `p` cross. */
  private meet(q: number, p: number): number {
    return (this.f[q]! + q * q - (this.f[p]! + p * p)) / (2 * q - 2 * p)
  }
}

/**
 * The signed distance of every pixel to the shape's edge, in pixels:
 * positive inside, negative outside, the edge halfway between an inside
 * and an outside pixel. `inside[i]` says whether pixel i is in the shape.
 *
 *   signedDistances(inside, 9, 9)[4 * 9 + 4] // 1.5 at the centre of a 3×3 square
 */
export function signedDistances(
  inside: ArrayLike<boolean>,
  width: number,
  height: number,
): Float64Array {
  const toOutside = distancesTo(inside, width, height, false)
  const toInside = distancesTo(inside, width, height, true)
  return Float64Array.from({ length: width * height }, (_, i) =>
    inside[i] ? toOutside[i]! - 0.5 : 0.5 - toInside[i]!,
  )
}

/** Each pixel's distance to the nearest pixel whose `inside` is `seed`. */
function distancesTo(
  inside: ArrayLike<boolean>,
  width: number,
  height: number,
  seed: boolean,
): Float64Array {
  const grid = Float64Array.from({ length: width * height }, (_, i) =>
    inside[i] === seed ? 0 : 1e20,
  )
  return squaredDistances(grid, width, height).map(Math.sqrt)
}
