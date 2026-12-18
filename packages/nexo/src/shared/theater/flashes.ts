import {
  FLASH_LIMIT,
  flashesInSecond,
  flashTimes,
  SAFE_AREA_SHARE,
  type ColorSample,
  type FlashTimes,
} from './flash-counter'
import type { TestClock } from './test-clock'

/** What the measured source needs from a Playwright page. */
export interface FlashPage {
  screenshot(): Promise<Uint8Array>
  /** An expression, or a function and its argument: Playwright's own `evaluate`, which runs outside the page's CSP. */
  evaluate<R>(expression: string): Promise<R>
  evaluate<R, A>(fn: (arg: A) => R, arg: A): Promise<R>
}

/** One region of the screen and what the counter found there. */
export interface MeasuredFlash {
  column: number
  row: number
  /** The most general flashes a second that more than WCAG's safe area of the region makes. */
  perSecond: number
  /** The same, for red flashes. */
  redPerSecond: number
  /** More than three a second of either kind, on more than the safe area (WCAG: 25 % of a 10 degree field). */
  fails: boolean
}

export interface FlashReport {
  regions: MeasuredFlash[]
  failures: MeasuredFlash[]
}

/** 3 × 3: each region is a ninth of the screen, exactly WCAG's 341 × 256 (its 10 degree field) at 1024 × 768. */
const GRID = 3
/**
 * Each region is counted in 8 × 8 cells: a pattern whose halves flash in
 * opposition (a checkerboard inverting) keeps the region's average, but
 * not each cell's. A finer pattern than a cell is averaged, as the eye
 * does (WCAG exempts fine, balanced patterns).
 */
const CELLS = 8
/** The cells across the screen, each way. */
const SIDE = GRID * CELLS
const FRAME_MS = 16

/**
 * The page's half: decodes a screenshot with the browser itself and
 * averages each cell's colour, `side` × `side` of them, row by row.
 * Sent to the page as its own source, so it may use nothing outside
 * itself.
 */
class PageCells {
  /** Each sRGB channel value in linear light, the way the eye adds light. */
  private readonly linear = Array.from({ length: 256 }, (_, v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })

  async read(
    png: string,
    side: number,
  ): Promise<{ r: number; g: number; b: number }[]> {
    const blob = await (await fetch(`data:image/png;base64,${png}`)).blob()
    const bitmap = await createImageBitmap(blob)
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const { data, width, height } = context.getImageData(
      0,
      0,
      bitmap.width,
      bitmap.height,
    )
    return Array.from({ length: side * side }, (_, i) =>
      this.average(data, width, height, side, i),
    )
  }

  /**
   * The average colour of cell `i`, every other pixel each way. Averaged
   * in linear light, then encoded back: half black, half white is the grey
   * of luminance 0.5 the eye sees, not sRGB 127 (luminance 0.21).
   */
  private average(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    grid: number,
    i: number,
  ) {
    const box = this.box(width, height, grid, i)
    const sum = { r: 0, g: 0, b: 0, n: 0 }
    for (let y = box.y0; y < box.y1; y += 2) {
      for (let x = box.x0; x < box.x1; x += 2)
        this.add(sum, data, (y * width + x) * 4)
    }
    const encoded = (total: number) => this.encoded(total / sum.n)
    return { r: encoded(sum.r), g: encoded(sum.g), b: encoded(sum.b) }
  }

  private add(
    sum: { r: number; g: number; b: number; n: number },
    data: Uint8ClampedArray,
    at: number,
  ): void {
    sum.r += this.linear[data[at]!]!
    sum.g += this.linear[data[at + 1]!]!
    sum.b += this.linear[data[at + 2]!]!
    sum.n++
  }

  /** Linear light back to an sRGB channel value (0–255), as the counter takes it. */
  private encoded(light: number): number {
    const c =
      light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055
    return c * 255
  }

  private box(width: number, height: number, grid: number, i: number) {
    const [column, row] = [i % grid, Math.floor(i / grid)]
    const x = (c: number) => Math.floor((c * width) / grid)
    const y = (r: number) => Math.floor((r * height) / grid)
    return { x0: x(column), x1: x(column + 1), y0: y(row), y1: y(row + 1) }
  }
}

const INSTALL = `window.theaterCells = new (${PageCells})()`

/** Runs in the page: the cells' colours, once `INSTALL` put the reader there. */
function readCells([png, side]: readonly [string, number]) {
  const cells = (window as unknown as { theaterCells?: PageCells }).theaterCells
  if (!cells) {
    throw new Error(
      'theater: flashes lost its reader in the page: the page navigated while it measured; measure once the page has loaded',
    )
  }
  return cells.read(png, side)
}

/** Bytes as base64, in chunks (a spread of a whole screenshot would overflow the stack). */
function base64Of(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(text)
}

/** One frame: the clock moves on, the screen is captured and read cell by cell. */
async function frame(
  page: FlashPage,
  clock: TestClock,
): Promise<Omit<ColorSample, 't'>[]> {
  await clock.advance(FRAME_MS)
  const png = base64Of(await page.screenshot())
  return page.evaluate(readCells, [png, SIDE] as const)
}

/**
 * The measured source of the flash checker: the page's real frames
 * — images, video and canvas included — captured on the test clock and
 * fed to WCAG 2.3.1's counter cell by cell, and judged region by region
 * (a 3 × 3 grid, each a ninth of the screen: a 10 degree field). A region
 * fails when more than WCAG's safe area (a quarter of it) flashes more than
 * three times a second. A flash smaller than a cell is averaged with what surrounds it,
 * so the predicted source is the finer check for small elements.
 *
 *   const report = await flashes(page, { seconds: 3, clock })
 *   expect(report.failures).toEqual([])
 */
export async function flashes(
  page: FlashPage,
  options: { seconds?: number; clock: TestClock },
): Promise<FlashReport> {
  const seconds = options.seconds ?? 3
  const frames = Math.round((seconds * 1000) / FRAME_MS)
  if (!(frames >= 1 && Number.isFinite(frames)))
    throw new RangeError(
      `theater: flashes measures at least one ${FRAME_MS} ms frame: seconds of ${FRAME_MS / 2000} or more, and finite; got ${seconds}`,
    )
  await page.evaluate(INSTALL) // an expression Playwright runs itself: no eval in the page, which its CSP may forbid
  const series = await recorded(page, options.clock, frames)
  const times = series.map(flashTimes)
  const regions = Array.from({ length: GRID * GRID }, (_, region) =>
    verdict(times, region),
  )
  return { regions, failures: regions.filter((region) => region.fails) }
}

/** Each cell's colour, frame by frame. */
async function recorded(
  page: FlashPage,
  clock: TestClock,
  frames: number,
): Promise<ColorSample[][]> {
  const series: ColorSample[][] = Array.from({ length: SIDE * SIDE }, () => [])
  for (let i = 0; i < frames; i++) {
    const cells = await frame(page, clock)
    cells.forEach((color, cell) =>
      series[cell]!.push({ t: i * FRAME_MS, ...color }),
    )
  }
  return series
}

/**
 * A region's verdict from its cells' flashes: the rate that more cells than
 * WCAG's safe area holds reach in the same second, of each kind — the
 * combined flashing area WCAG allows is 25 % of a 10 degree field, the same
 * share the predicted source judges by. Cells that flash in different
 * seconds don't add up.
 */
function verdict(times: FlashTimes[], region: number): MeasuredFlash {
  const [column, row] = [region % GRID, Math.floor(region / GRID)]
  const cells = times.filter((_, cell) => {
    const [x, y] = [cell % SIDE, Math.floor(cell / SIDE)]
    return Math.floor(x / CELLS) === column && Math.floor(y / CELLS) === row
  })
  const safeCells = Math.floor(SAFE_AREA_SHARE * SIDE * SIDE) // the cells the safe area holds, whole
  // Seconds starting at each transition of any cell are enough to find the most; [safeCells] in descending order is the rate more cells than the safe area reach
  const rateOverSafeArea = (cellTimes: number[][]) => {
    let most = 0
    for (const start of new Set(cellTimes.flat())) {
      const rates = cellTimes.map((transitions) =>
        flashesInSecond(transitions, start),
      )
      most = Math.max(most, rates.toSorted((a, b) => b - a)[safeCells]!)
    }
    return most
  }
  const perSecond = rateOverSafeArea(cells.map((cell) => cell.general))
  const redPerSecond = rateOverSafeArea(cells.map((cell) => cell.red))
  const fails = perSecond > FLASH_LIMIT || redPerSecond > FLASH_LIMIT
  return { column, row, perSecond, redPerSecond, fails }
}
