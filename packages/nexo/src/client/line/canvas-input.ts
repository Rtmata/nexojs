import type { PointerInput } from './events'

/**
 * Reads a canvas's pointer and wheel input as plain data until `signal`
 * aborts, where Pixi's EventSystem listens: presses, entering and leaving
 * on the canvas; moves on the whole document, so a drag goes on off the
 * canvas; releases and cancels on the whole window, one off the canvas
 * being `pointerupoutside`; the context menu on the canvas. While it reads, the canvas takes touches itself
 * (`touch-action: none`) instead of scrolling the page; its own
 * `touch-action` and cursor come back when it stops.
 */
export function canvasInputs(
  canvas: HTMLCanvasElement,
  take: (input: PointerInput) => void,
  { signal }: { readonly signal: AbortSignal },
): void {
  if (signal.aborted) return
  const page = canvas.ownerDocument
  const options = { capture: true, signal }
  const read = (event: MouseEvent) =>
    take(inputOf(canvas, event, event.type as PointerInput['type']))
  page.addEventListener('pointermove', read, options)
  canvas.addEventListener('pointerdown', read, options)
  canvas.addEventListener('pointerover', read, options)
  canvas.addEventListener('pointerleave', read, options)
  canvas.addEventListener('contextmenu', read, options) // a PointerEvent in Chrome, a MouseEvent elsewhere
  page.defaultView!.addEventListener('pointercancel', read, options) // where Pixi's is commented out (its issue #9538)
  page.defaultView!.addEventListener(
    'pointerup',
    (event) => {
      const on = event.composedPath()[0] === canvas
      take(inputOf(canvas, event, on ? 'pointerup' : 'pointerupoutside'))
    },
    options,
  )
  // Not passive, unlike Pixi's: preventDefault in a wheel handler stops the page scrolling
  canvas.addEventListener(
    'wheel',
    (event) => take(inputOf(canvas, event, 'wheel')),
    { ...options, passive: false },
  )
  {
    // the canvas takes touches, and gives back its own settings when it stops
    const { touchAction, cursor } = canvas.style
    canvas.style.touchAction = 'none'
    const restore = () => Object.assign(canvas.style, { touchAction, cursor })
    signal.addEventListener('abort', restore, { once: true })
  }
}

/** A DOM event as an input: its point from the canvas's corner, the canvas's CSS size, the pointer's data (a wheel's is the mouse's). */
function inputOf(
  canvas: HTMLCanvasElement,
  event: MouseEvent,
  type: PointerInput['type'],
): PointerInput {
  const box = canvas.getBoundingClientRect()
  const pointer = event as Partial<PointerEvent> & {
    readonly altitudeAngle?: number
    readonly azimuthAngle?: number
  }
  const wheel = event as Partial<WheelEvent>
  return {
    type,
    x: event.clientX - box.left,
    y: event.clientY - box.top,
    canvasWidth: box.width,
    canvasHeight: box.height,
    client: [event.clientX, event.clientY],
    page: [event.pageX, event.pageY],
    screen: [event.screenX, event.screenY],
    movement: [event.movementX ?? 0, event.movementY ?? 0],
    pointerId: pointer.pointerId ?? 1,
    pointerType: pointer.pointerType ?? 'mouse',
    isPrimary: pointer.isPrimary ?? true,
    button: event.button,
    buttons: event.buttons,
    pressure: pointer.pressure ?? 0,
    tangentialPressure: pointer.tangentialPressure ?? 0,
    tiltX: pointer.tiltX ?? 0,
    tiltY: pointer.tiltY ?? 0,
    twist: pointer.twist ?? 0,
    altitudeAngle: pointer.altitudeAngle ?? Math.PI / 2, // the spec's defaults: upright, at 0
    azimuthAngle: pointer.azimuthAngle ?? 0,
    width: pointer.width ?? 1,
    height: pointer.height ?? 1,
    altKey: event.altKey,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
    deltaX: wheel.deltaX ?? 0,
    deltaY: wheel.deltaY ?? 0,
    deltaZ: wheel.deltaZ ?? 0,
    deltaMode: wheel.deltaMode ?? 0,
    timeStamp: event.timeStamp,
    preventDefault: () => event.preventDefault(),
  }
}
