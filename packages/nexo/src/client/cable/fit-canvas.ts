import type { Cable } from './cable'

/** What `fitCanvas` posts to a worker, and `followSize` applies: the buffer's size, and the density. */
type SizeMessage = {
  readonly type: 'cable:size'
  readonly width: number
  readonly height: number
  readonly resolution: number
}

/**
 * Sets the canvas's buffer to its size on screen times the display's
 * density now, and keeps it so until `signal` aborts: sharp on a HiDPI screen, after a zoom,
 * on another monitor. Its CSS size (its content box: inside any border
 * and padding, before transforms) × `devicePixelRatio`, rounded, as
 * Pixi does, in every browser: one way, the same in all (the device-pixel
 * box isn't in Safari, and can't be checked under a test's emulated
 * density). Size the canvas with CSS; read `canvas.width` for the pixels
 * it has. With `renderer` (island's, or anything with a `resolution`),
 * its `resolution` follows `devicePixelRatio` too, from now on, so the
 * scene's CSS pixels are drawn in the canvas's real ones. With
 * `onResize`, it is called with the buffer's size and the density each
 * time either changes, the first sizing included: a new size empties
 * the canvas, so it is where to clear or draw again.
 *
 *   fitCanvas(canvas, { signal, renderer: view })
 *   fitCanvas(canvas, { signal, onResize: () => clear(gpu, 'black') })
 *
 * With `resolution`, the density used is what it makes of
 * `devicePixelRatio`, asked again on every change of density: the
 * buffer, the renderer's `resolution`, `onResize` and the worker's
 * message all carry it. What it gives must be a number above 0, or it
 * throws.
 *
 *   fitCanvas(canvas, { signal, renderer: view, resolution: (dpr) => Math.max(dpr, 2) }) // at least 2: supersampled on a 1x screen
 *   fitCanvas(canvas, { signal, renderer: view, resolution: (dpr) => Math.min(dpr, 2) }) // at most 2: fewer pixels on a 3x phone
 *
 * Only on the page: a worker has no ResizeObserver, matchMedia or
 * `devicePixelRatio`. A canvas handed to a worker can't be resized from
 * the page: give `worker`, and the size and density are posted to it
 * (`{ type: 'cable:size', width, height, resolution }`; your own
 * `onmessage` sees it too: skip the `cable:` ones), where `followSize`
 * applies them.
 *
 *   const offscreen = canvas.transferControlToOffscreen()
 *   worker.postMessage({ canvas: offscreen }, [offscreen])
 *   fitCanvas(canvas, { signal, worker })
 */
export function fitCanvas(
  canvas: HTMLCanvasElement,
  options: {
    readonly signal: AbortSignal
    readonly renderer?: { resolution: number }
    readonly worker?: { postMessage(message: unknown): void }
    readonly onResize?: (size: {
      readonly width: number
      readonly height: number
      readonly resolution: number
    }) => void
    /** The density to draw at, from the display's: `devicePixelRatio` itself by default. */
    readonly resolution?: (devicePixelRatio: number) => number
  },
): void {
  if (typeof ResizeObserver === 'undefined')
    throw new Error(
      'cable: fitCanvas needs the page (ResizeObserver, matchMedia), not a worker; on the page, fitCanvas(canvas, { signal, worker }) measures the canvas and posts its size, and in the worker followSize(gpu, self, { signal }) sets it',
    )
  const { signal, renderer, worker, onResize } = options
  const densityOf = options.resolution ?? ((ratio: number) => ratio)
  if (signal.aborted) return
  let fitted = { width: 0, height: 0, resolution: 0 } // what the last fit set: none yet
  /** The buffer for a CSS size, at the density now (as `resolution` makes it): set, or posted to the worker; then told, when it changed. */
  const fit = (cssWidth: number, cssHeight: number) => {
    const resolution = densityOf(devicePixelRatio)
    if (!(Number.isFinite(resolution) && resolution > 0))
      throw new Error(
        `cable: fitCanvas's resolution gave ${resolution} for devicePixelRatio ${devicePixelRatio}; it must be a number above 0`,
      )
    const width = Math.max(1, Math.round(cssWidth * resolution))
    const height = Math.max(1, Math.round(cssHeight * resolution))
    if (renderer) renderer.resolution = resolution
    if (worker) {
      const message: SizeMessage = {
        type: 'cable:size',
        width,
        height,
        resolution,
      }
      worker.postMessage(message)
    } else {
      // only when it changes: setting the size clears the canvas
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
    }
    const same =
      fitted.width === width &&
      fitted.height === height &&
      fitted.resolution === resolution
    fitted = { width, height, resolution }
    if (!same) onResize?.(fitted)
  }
  /** The content box, in CSS pixels before any transform, as the observer measures it, measured now (forcing the layout). */
  const contentBox = () => {
    const style = getComputedStyle(canvas)
    // a canvas not shown gives what was written: 'auto', or a percentage
    // of nothing; only pixels are a size, anything else is 0, as the observer says
    const px = (value: string) => (value.endsWith('px') ? parseFloat(value) : 0)
    const borderBox = style.boxSizing === 'border-box' // its width and height count the padding and borders: taken off
    const across =
      px(style.paddingLeft) +
      px(style.paddingRight) +
      px(style.borderLeftWidth) +
      px(style.borderRightWidth)
    const down =
      px(style.paddingTop) +
      px(style.paddingBottom) +
      px(style.borderTopWidth) +
      px(style.borderBottomWidth)
    return {
      width: px(style.width) - (borderBox ? across : 0),
      height: px(style.height) - (borderBox ? down : 0),
    }
  }
  // what every fit is from: measured now, as the observer first answers a frame later and until then the canvas would be 300 × 150
  let css = contentBox()
  fit(css.width, css.height)
  const observer = new ResizeObserver(([entry]) => {
    const box = entry!.contentBoxSize[0]!
    css = { width: box.inlineSize, height: box.blockSize }
    fit(css.width, css.height)
  })
  observer.observe(canvas)
  onDensityChange(() => {
    // measured again: a zoom changes the CSS box with the density, and its
    // change comes before the observer's in the frame
    css = contentBox()
    fit(css.width, css.height)
  }, signal)
  signal.addEventListener('abort', () => observer.disconnect(), {
    once: true,
  })
}

/** Calls `changed` each time `devicePixelRatio` changes (zoom, another monitor), until `signal` aborts. */
function onDensityChange(changed: () => void, signal: AbortSignal): void {
  const query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
  const next = () => {
    changed()
    // the query is fixed to the ratio it was made with: a new one for the new ratio
    onDensityChange(changed, signal)
  }
  query.addEventListener('change', next, { once: true, signal })
}

/**
 * The worker's half of `fitCanvas(canvas, { signal, worker })`: each
 * size the page posts is set on the surface (the `OffscreenCanvas`), and
 * the density on `renderer`'s `resolution`, until `signal` aborts. It
 * listens to `scope`'s messages: the worker's own `self`, or a
 * `MessagePort` the page posts to.
 *
 *   const gpu = cable(data.canvas, { signal })
 *   const view = renderer(gpu, { signal, backend: cable })
 *   followSize(gpu, self, { signal, renderer: view })
 */
export function followSize(
  gpu: Cable,
  scope: {
    addEventListener(
      type: 'message',
      listener: (event: MessageEvent) => void,
      options: { readonly signal: AbortSignal },
    ): void
  },
  options: {
    readonly signal: AbortSignal
    readonly renderer?: { resolution: number }
  },
): void {
  const { signal, renderer } = options
  const apply = ({ data }: MessageEvent<SizeMessage>) => {
    if (data?.type !== 'cable:size') return
    const { surface } = gpu
    if (surface.width !== data.width) surface.width = data.width // only when it changes: setting the size clears it
    if (surface.height !== data.height) surface.height = data.height
    if (renderer) renderer.resolution = data.resolution
  }
  scope.addEventListener('message', apply, { signal })
}
