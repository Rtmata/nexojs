/**
 * Keeps the canvas's buffer at its size on screen times the display's
 * density, until `signal` aborts: sharp on a HiDPI screen, after a zoom,
 * on another monitor. Its CSS size × `devicePixelRatio`, rounded, as
 * Pixi does, in every browser: one way, the same in all (the device-pixel
 * box isn't in Safari, and can't be checked under a test's emulated
 * density). Size the canvas with CSS; read `canvas.width` for the pixels
 * it has.
 *
 *   fitCanvas(canvas, { signal })
 *
 * Only on the page, and only on a canvas still its own: a worker has no
 * ResizeObserver, matchMedia or devicePixelRatio, and a canvas handed to
 * a worker with `transferControlToOffscreen()` can't be resized from the
 * page. For that one, the page measures it and posts the size; the
 * worker sets the OffscreenCanvas's `width` and `height`.
 */
export function fitCanvas(
  canvas: HTMLCanvasElement,
  options: { readonly signal: AbortSignal },
): void {
  if (typeof ResizeObserver === 'undefined')
    throw new Error(
      "cable: fitCanvas needs the page (ResizeObserver, matchMedia), not a worker; the page measures its canvas and posts the size, and the worker sets the OffscreenCanvas's width and height",
    )
  if (options.signal.aborted) return
  const observer = new ResizeObserver(([entry]) => resize(canvas, entry!))
  observer.observe(canvas)
  onDensityChange(() => resizeNow(canvas), options.signal)
  options.signal.addEventListener('abort', () => observer.disconnect(), {
    once: true,
  })
}

function resize(canvas: HTMLCanvasElement, entry: ResizeObserverEntry): void {
  const css = entry.contentBoxSize[0]!
  setSize(
    canvas,
    css.inlineSize * devicePixelRatio,
    css.blockSize * devicePixelRatio,
  )
}

/** A density change alone doesn't resize the CSS box: measure again. */
function resizeNow(canvas: HTMLCanvasElement): void {
  const { width, height } = canvas.getBoundingClientRect()
  setSize(canvas, width * devicePixelRatio, height * devicePixelRatio)
}

/** Only when it changes: setting the size clears the canvas. */
function setSize(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): void {
  const [w, h] = [
    Math.max(1, Math.round(width)),
    Math.max(1, Math.round(height)),
  ]
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
}

/** Calls `changed` each time `devicePixelRatio` changes (zoom, another monitor), until `signal` aborts. */
function onDensityChange(changed: () => void, signal: AbortSignal): void {
  const query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
  const next = () => (changed(), onDensityChange(changed, signal))
  query.addEventListener('change', next, { once: true, signal })
}
