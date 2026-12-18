import { canvasInputs } from './canvas-input'
import { childrenOf, hitPath, localPoint, moveHit, type HitTest } from './hit'
import type { Common } from './nodes'
import { ticker, type FrameSource } from './ticker'

/** Every type `events` sends, Pixi's names (and the cancels Pixi leaves out). */
export type SceneEventType =
  | 'pointerdown'
  | 'pointerup'
  | 'pointerupoutside'
  | 'pointercancel'
  | 'pointermove'
  | 'pointerover'
  | 'pointerout'
  | 'pointerenter'
  | 'pointerleave'
  | 'pointertap'
  | 'mousedown'
  | 'mouseup'
  | 'mouseupoutside'
  | 'mousemove'
  | 'mouseover'
  | 'mouseout'
  | 'mouseenter'
  | 'mouseleave'
  | 'click'
  | 'rightdown'
  | 'rightup'
  | 'rightupoutside'
  | 'rightclick'
  | 'touchstart'
  | 'touchend'
  | 'touchendoutside'
  | 'touchcancel'
  | 'touchmove'
  | 'tap'
  | 'contextmenu'
  | 'wheel'
  | GlobalMoveType

/** Moves every target gets, wherever the pointer is: no capture phase, no bubbling. */
export type GlobalMoveType =
  'globalpointermove' | 'globalmousemove' | 'globaltouchmove'

/** A key of a node's `listeners`: the type, or the type and `capture` for the capture phase (Pixi's own keys). */
export type ListenerKey =
  SceneEventType | `${Exclude<SceneEventType, GlobalMoveType>}capture`

/** A node's handlers by key, in sight: `{ pointertap: [ƒ] }`. */
export type Listeners = {
  [key in ListenerKey]?: ((event: SceneEvent) => void)[]
}

/** The phases, numbered as the DOM's (and Pixi's) `eventPhase`. */
export const CAPTURING = 1
export const AT_TARGET = 2
export const BUBBLING = 3

/**
 * One event in the scene, as plain data: Pixi's `FederatedPointerEvent`
 * and `FederatedWheelEvent` fields, the point in scene pixels.
 */
export interface SceneEvent<N extends Common = Common> {
  readonly type: SceneEventType
  /** The node it happened to: the topmost target under the pointer (for upoutside and the cancels, the one pressed). `null` only for a global move over nothing. */
  readonly target: N | null
  /** The node whose handler runs now. */
  readonly currentTarget: N
  /** 1 capturing, 2 at the target, 3 bubbling. */
  readonly eventPhase: number
  /** From the root down to the target: who gets it, in the capture phase, then back up. */
  readonly path: readonly N[]
  /** Where the pointer is, in scene pixels (the space the root sits in). */
  readonly global: readonly [number, number]
  /** In CSS pixels: from the window's corner (the DOM's `clientX/Y`), the page's (`pageX/Y`), the monitor's (`screenX/Y`, not Pixi's `screen`, which is `global`). */
  readonly client: readonly [number, number]
  readonly page: readonly [number, number]
  readonly screen: readonly [number, number]
  /** How far the mouse moved since its last event, in CSS pixels (the DOM's `movementX/Y`; it keeps counting under pointer lock). */
  readonly movement: readonly [number, number]
  readonly pointerId: number
  /** `mouse`, `pen` or `touch`. */
  readonly pointerType: string
  readonly isPrimary: boolean
  /** The button that changed: 0 main, 1 middle, 2 secondary (right). */
  readonly button: number
  /** The buttons held, as bits: 1 main, 2 secondary, 4 middle. */
  readonly buttons: number
  readonly pressure: number
  readonly tangentialPressure: number
  readonly tiltX: number
  readonly tiltY: number
  readonly twist: number
  /** A pen's angles, in radians: from the surface (π/2 upright, the default) and around it from the X axis (0 the default). */
  readonly altitudeAngle: number
  readonly azimuthAngle: number
  /** The contact's size, in CSS pixels. */
  readonly width: number
  readonly height: number
  readonly altKey: boolean
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly shiftKey: boolean
  /** For `click`, `tap` and `pointertap`: how many in a row (2 is a double click). */
  readonly detail: number
  /** For `wheel`: how far, in `deltaMode` units (0 pixels, 1 lines, 2 pages). */
  readonly deltaX: number
  readonly deltaY: number
  readonly deltaZ: number
  readonly deltaMode: number
  /** When the input happened, in ms (the DOM event's `timeStamp`). */
  readonly timeStamp: number
  readonly defaultPrevented: boolean
  readonly propagationStopped: boolean
  readonly propagationImmediatelyStopped: boolean
  /** Stops what the browser would do with the input (on the page; a worker gets it too late). */
  preventDefault(): void
  /** No node after this one gets it. */
  stopPropagation(): void
  /** Not even this node's other handlers. */
  stopImmediatePropagation(): void
  /** The point in `node`'s own space; `node` is under the root. */
  getLocalPosition(node: Common): readonly [number, number]
}

/**
 * A pointer or wheel input as plain data: what a canvas's DOM events
 * give, and what a worker gets posted.
 */
export interface PointerInput {
  /** The DOM's type; `pointerupoutside` for a release off the canvas. */
  readonly type:
    | 'pointerdown'
    | 'pointermove'
    | 'pointerup'
    | 'pointerupoutside'
    | 'pointercancel'
    | 'pointerover'
    | 'pointerleave'
    | 'contextmenu'
    | 'wheel'
  /** Where, in CSS pixels from the canvas's top-left corner. */
  readonly x: number
  readonly y: number
  /** The DOM's own points, in CSS pixels: client, page, screen; and the movement. */
  readonly client: readonly [number, number]
  readonly page: readonly [number, number]
  readonly screen: readonly [number, number]
  readonly movement: readonly [number, number]
  /** The canvas's size on the page, in CSS pixels. */
  readonly canvasWidth: number
  readonly canvasHeight: number
  readonly pointerId: number
  readonly pointerType: string
  readonly isPrimary: boolean
  readonly button: number
  readonly buttons: number
  readonly pressure: number
  readonly tangentialPressure: number
  readonly tiltX: number
  readonly tiltY: number
  readonly twist: number
  readonly altitudeAngle: number
  readonly azimuthAngle: number
  readonly width: number
  readonly height: number
  readonly altKey: boolean
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly shiftKey: boolean
  readonly deltaX: number
  readonly deltaY: number
  readonly deltaZ: number
  readonly deltaMode: number
  readonly timeStamp: number
  /** The DOM event's own, on the page; not posted to a worker. */
  readonly preventDefault?: () => void
}

/** Where `events` reads input from when it isn't the canvas itself: a worker's `pointerMessages(self)`, a test's own. */
export interface PointerSource {
  /** Calls `take` with each input until `signal` aborts. */
  listen(
    take: (input: PointerInput) => void,
    options: { readonly signal: AbortSignal },
  ): void
  /** Shows `cursor` (CSS; `''` the canvas's own) over the canvas. */
  cursor(cursor: string): void
}

/**
 * Where a point of the canvas is in the scene: (x, y) in CSS pixels from
 * its top-left corner, the canvas shown `width × height` CSS pixels.
 * island's `mapPosition(renderer)` gives one.
 */
export type ViewMap = (
  x: number,
  y: number,
  width: number,
  height: number,
) => readonly [number, number]

export interface EventsOptions {
  /** Stops reading input. */
  readonly signal: AbortSignal
  /** From the canvas to the scene: island's `mapPosition(renderer)`. */
  readonly view: ViewMap
  /** The module's hit test: island's `hitTestOf(renderer)`, or `hitTest` without one. */
  readonly hitTest: HitTest
  /** The frames `dynamic` nodes get their still-pointer moves on: `requestAnimationFrame` by default (line's ticker). */
  readonly frames?: FrameSource
}

/**
 * Pointer events for the scene under `root`, drawn on one canvas, until
 * `signal` aborts: Pixi's types, phases and rules, sent to the handlers
 * in each node's `listeners`. On the page `source` is the canvas; in a
 * worker it is `pointerMessages(self)`, with `forwardEvents` on the page.
 *
 *   import { hitTestOf, mapPosition } from '@nexoamigos/nexo/island'
 *   button.eventMode = 'static'
 *   on(button, 'pointertap', () => start(), { signal })
 *   events(canvas, stage, { signal, view: mapPosition(view), hitTest: hitTestOf(view) })
 */
export function events<N extends Common>(
  source: HTMLCanvasElement | PointerSource,
  root: N,
  options: EventsOptions,
): void {
  const { signal } = options
  if (signal.aborted) return
  const from = 'listen' in source ? source : canvasSource(source)
  const boundary = new Boundary(root, options, from)
  from.listen((input) => boundary.take(input), { signal })
  ticker(({ dt }) => boundary.tick(dt), { signal, source: options.frames })
}

/**
 * The canvas as a source: its DOM events, and its cursor. A node's is
 * written on the canvas; off every node (`''`) the canvas shows its own,
 * whatever the page wrote in its style: untouched while no node had the
 * cursor, and given back, as it was when a node took it, when one leaves.
 * `forwardEvents` reads it too, for a scene in a worker.
 */
export function canvasSource(canvas: HTMLCanvasElement): PointerSource {
  let own: string | null = null // the canvas's own while a node's shows; null: no node's shows
  return {
    listen: (take, options) => canvasInputs(canvas, take, options),
    cursor: (cursor) => {
      if (cursor) {
        own ??= canvas.style.cursor
        canvas.style.cursor = cursor
      } else if (own !== null) {
        canvas.style.cursor = own
        own = null
      }
    },
  }
}

/** What `events` keeps for each pointer, by its id. */
interface Tracking<N> {
  /** The path it is over, root first: where pointerout and pointerleave start. */
  over: N[] | null
  /** By button, the path pressed: where upoutside goes, and what a click needs. */
  readonly pressed: Map<number, N[]>
}

/** How often a still pointer re-tests `dynamic` nodes: Pixi's `interactionFrequency`, 10 frames at 60 fps. */
const STILL_MOVE_EVERY_MS = (10 * 1000) / 60

/** Clicks closer than this, in ms, on the same target count as one more in a row (Pixi's). */
const CLICK_RUN_MS = 200

type Live<N extends Common> = {
  -readonly [K in keyof SceneEvent<N>]: SceneEvent<N>[K]
}

/**
 * Turns inputs into scene events for one root, as Pixi's `EventBoundary`
 * maps them: hit test, then each event's own rules.
 */
class Boundary<N extends Common> {
  readonly #root: N
  readonly #options: EventsOptions
  readonly #source: PointerSource

  /**
   * By pointerId. The mouse keeps its one id; every touch (and a pen's
   * stroke) comes with a new one, so a pointer that isn't the mouse is
   * forgotten once it is off the canvas with nothing pressed.
   */
  readonly #pointers = new Map<number, Tracking<N>>()
  /** By button, the last click of any pointer: its target, when, and how many in a row (a double tap is two touches). */
  readonly #clicks = new Map<
    number,
    { target: N; time: number; count: number }
  >()
  /** The cursor the hovered node asks for, and the one shown. */
  #cursorWanted: string | null = null
  #cursorShown: string | undefined
  /** The last pointer input on the canvas, for still-pointer moves: none while the pointer is off it (a cancel's point isn't one to move from). */
  #lastInput: PointerInput | null = null
  /** Whether a real move came since the last still-pointer check. */
  #movedSinceStillCheck = false
  /** Whether the last hit test met a `dynamic` node. */
  #hitDynamic = false
  /** ms since the last still-pointer check. */
  #msSinceStillCheck = 0

  constructor(root: N, options: EventsOptions, source: PointerSource) {
    this.#root = root
    this.#options = options
    this.#source = source
  }

  take(input: PointerInput): void {
    const { x, y, canvasWidth, canvasHeight } = input
    const onCanvas = x >= 0 && y >= 0 && x < canvasWidth && y < canvasHeight // the document's moves come from off it too
    if (input.type === 'pointerleave' || !onCanvas) this.#lastInput = null
    else if (input.type !== 'wheel' && input.type !== 'pointercancel')
      this.#lastInput = input
    if (input.type === 'pointermove') this.#movedSinceStillCheck = true
    this.#route(input)
    this.#showCursor()
  }

  /** Pixi's EventsTicker: a still pointer over moving `dynamic` nodes gets the move it would have made. */
  tick(dt: number): void {
    this.#msSinceStillCheck += dt
    if (this.#msSinceStillCheck < STILL_MOVE_EVERY_MS) return
    this.#msSinceStillCheck = 0
    const last = this.#lastInput
    if (!this.#hitDynamic || !last || last.pointerType === 'touch') return
    if (this.#movedSinceStillCheck) {
      this.#movedSinceStillCheck = false
      return
    }
    this.#route({ ...last, type: 'pointermove' })
    this.#showCursor()
  }

  /** Sends an input to what its type does. */
  #route(input: PointerInput): void {
    const global = this.#options.view(
      input.x,
      input.y,
      input.canvasWidth,
      input.canvasHeight,
    )
    if (input.type === 'pointerdown') this.#down(input, global)
    else if (input.type === 'pointermove') this.#move(input, global)
    else if (input.type === 'pointerup') this.#up(input, global)
    else if (input.type === 'pointerupoutside') this.#upOutside(input, global)
    else if (input.type === 'pointerover') this.#over(input, global)
    else if (input.type === 'pointerleave') this.#out(input, global)
    else if (input.type === 'pointercancel') this.#cancel(input, global)
    else this.#send(input, global, input.type, this.#hit(global)) // contextmenu, wheel
  }

  #down(input: PointerInput, global: Point): void {
    const path = this.#hit(global)
    this.#send(input, global, 'pointerdown', path)
    if (input.pointerType === 'touch')
      this.#send(input, global, 'touchstart', path)
    else if (mouseLike(input))
      this.#send(
        input,
        global,
        input.button === 2 ? 'rightdown' : 'mousedown',
        path,
      )
    this.#tracking(input.pointerId).pressed.set(input.button, path)
  }

  #move(input: PointerInput, global: Point): void {
    const { path, dynamic, everyone } = moveHit(
      this.#root,
      ...global,
      this.#options.hitTest,
    )
    this.#hitDynamic = dynamic // a global move tests every target, hit or not
    const [target, mouse] = [path.at(-1), mouseLike(input)]
    const tracking = this.#tracking(input.pointerId)
    const before = mounted(tracking.over)
    if (before.length > 0 && before.at(-1) !== target) {
      // out of what it was over, and leave what it isn't in anymore
      this.#send(input, global, 'pointerout', before)
      if (mouse) this.#send(input, global, 'mouseout', before)
      this.#leave(input, global, before, path)
    }
    if (before.at(-1) !== target) {
      // over what it is on now, and enter what it wasn't in before
      this.#send(input, global, 'pointerover', path)
      if (mouse) this.#send(input, global, 'mouseover', path)
      this.#enter(input, global, path, before)
    }
    this.#send(input, global, 'pointermove', path)
    if (input.pointerType === 'touch')
      this.#send(input, global, 'touchmove', path)
    if (mouse) this.#send(input, global, 'mousemove', path)
    {
      // every target gets the global moves, hit or not
      const types: GlobalMoveType[] = ['globalpointermove']
      if (input.pointerType === 'touch') types.push('globaltouchmove')
      if (mouse) types.push('globalmousemove')
      for (const node of everyone)
        for (const type of types) {
          const event = this.#event(input, global, type, path, target ?? null)
          this.#notify(event, node, BUBBLING)
        }
    }
    if (mouse) this.#cursorWanted = target?.cursor ?? null
    tracking.over = path
  }

  /** The pointer came onto the canvas. */
  #over(input: PointerInput, global: Point): void {
    const path = this.#hit(global)
    this.#send(input, global, 'pointerover', path)
    if (mouseLike(input)) this.#send(input, global, 'mouseover', path)
    if (input.pointerType === 'mouse')
      this.#cursorWanted = path.at(-1)?.cursor ?? null
    this.#enter(input, global, path, [])
    this.#tracking(input.pointerId).over = path
  }

  /** The pointer left the canvas. */
  #out(input: PointerInput, global: Point): void {
    const tracking = this.#tracking(input.pointerId)
    if (tracking.over) {
      const before = mounted(tracking.over)
      this.#send(input, global, 'pointerout', before)
      if (mouseLike(input)) this.#send(input, global, 'mouseout', before)
      this.#leave(input, global, before, [])
      tracking.over = null
    }
    this.#cursorWanted = null
    if (input.pointerType !== 'mouse' && tracking.pressed.size === 0)
      this.#pointers.delete(input.pointerId)
  }

  #up(input: PointerInput, global: Point): void {
    const path = this.#hit(global)
    this.#send(input, global, 'pointerup', path)
    if (input.pointerType === 'touch')
      this.#send(input, global, 'touchend', path)
    else if (mouseLike(input))
      this.#send(
        input,
        global,
        input.button === 2 ? 'rightup' : 'mouseup',
        path,
      )
    const tracking = this.#tracking(input.pointerId)
    const pressed = mounted(tracking.pressed.get(input.button))
    tracking.pressed.delete(input.button)
    // released off what was pressed: upoutside on it and each parent the release isn't in; the click goes to the one it is
    let at = pressed.length - 1
    for (; at >= 0 && !path.includes(pressed[at]!); at--)
      this.#outside(input, global, pressed, pressed[at]!)
    const clicked = pressed.slice(0, at + 1)
    if (clicked.length > 0) this.#click(input, global, clicked)
  }

  /** Released off the canvas: upoutside on what was pressed and every parent. */
  #upOutside(input: PointerInput, global: Point): void {
    const tracking = this.#tracking(input.pointerId)
    const pressed = mounted(tracking.pressed.get(input.button))
    tracking.pressed.delete(input.button)
    for (let at = pressed.length - 1; at >= 0; at--)
      this.#outside(input, global, pressed, pressed[at]!)
    // off the canvas, it left already: forgotten as `out` forgets it
    if (input.pointerType !== 'mouse' && tracking.pressed.size === 0)
      this.#pointers.delete(input.pointerId)
  }

  /**
   * The browser took the pointer (a scroll, a system gesture, the app
   * hidden): its press is over. As the PR that fixes Pixi's (#12210),
   * the cancel goes to what was pressed, not to a hit test (a cancel's
   * point and button can't be trusted), and the press is forgotten, so
   * no later release clicks it. With nothing pressed, nothing is sent.
   * A pointer that isn't the mouse then leaves, as the browser sends
   * pointerout and pointerleave after a cancel: `out` sends them to what
   * it was over and forgets it. The canvas's own leave may never come (a
   * touch scrolling beside the canvas: the cancel and the moves are the
   * whole document's).
   */
  #cancel(input: PointerInput, global: Point): void {
    const tracking = this.#tracking(input.pointerId)
    for (const path of tracking.pressed.values()) {
      const pressed = mounted(path)
      this.#send(input, global, 'pointercancel', pressed)
      if (input.pointerType === 'touch')
        this.#send(input, global, 'touchcancel', pressed)
    }
    tracking.pressed.clear()
    if (input.pointerType !== 'mouse') this.#out(input, global)
  }

  #click(input: PointerInput, global: Point, path: N[]): void {
    const target = path.at(-1)!
    const last = this.#clicks.get(input.button)
    const inARow =
      last?.target === target && input.timeStamp - last.time < CLICK_RUN_MS
    const count = inARow ? last.count + 1 : 1
    this.#clicks.set(input.button, { target, time: input.timeStamp, count })
    const types: SceneEventType[] = []
    if (input.pointerType === 'mouse')
      types.push(input.button === 2 ? 'rightclick' : 'click')
    else if (input.pointerType === 'touch') types.push('tap')
    types.push('pointertap')
    for (const type of types) {
      const event = this.#event(input, global, type, path)
      event.detail = count
      this.#dispatch(event)
    }
  }

  /** pointerleave (and mouseleave) on each node of `before` the pointer isn't in anymore, the deepest first. */
  #leave(input: PointerInput, global: Point, before: N[], after: N[]) {
    for (
      let at = before.length - 1;
      at >= 0 && !after.includes(before[at]!);
      at--
    )
      this.#notifyAtTarget(input, global, before.slice(0, at + 1), [
        'pointerleave',
        'mouseleave',
      ])
  }

  /** pointerenter (and mouseenter) on each node of `after` it wasn't in before, the deepest first. */
  #enter(input: PointerInput, global: Point, after: N[], before: N[]) {
    for (
      let at = after.length - 1;
      at >= 0 && !before.includes(after[at]!);
      at--
    )
      this.#notifyAtTarget(input, global, after.slice(0, at + 1), [
        'pointerenter',
        'mouseenter',
      ])
  }

  /** An event that doesn't travel: only the last node of `path` gets it, as its target (the mouse's twin too, for a mouse). */
  #notifyAtTarget(
    input: PointerInput,
    global: Point,
    path: N[],
    [pointer, mouse]: [SceneEventType, SceneEventType],
  ): void {
    const node = path.at(-1)!
    this.#notify(this.#event(input, global, pointer, path), node, AT_TARGET)
    if (mouseLike(input))
      this.#notify(this.#event(input, global, mouse, path), node, AT_TARGET)
  }

  /** upoutside on `node`, one of what was pressed; the target is the node pressed. */
  #outside(input: PointerInput, global: Point, pressed: N[], node: N) {
    const types: SceneEventType[] = ['pointerupoutside']
    if (input.pointerType === 'touch') types.push('touchendoutside')
    else if (mouseLike(input))
      types.push(input.button === 2 ? 'rightupoutside' : 'mouseupoutside')
    for (const type of types)
      this.#notify(this.#event(input, global, type, pressed), node, BUBBLING)
  }

  /** The hit test, from the root; it notes whether it met a `dynamic` node. */
  #hit(global: Point): N[] {
    const found = hitPath(this.#root, ...global, this.#options.hitTest)
    this.#hitDynamic = found.dynamic
    return found.path
  }

  /** Sends a new event of `type` down `path` and back up, if there is a target. */
  #send(input: PointerInput, global: Point, type: SceneEventType, path: N[]) {
    if (path.length > 0) this.#dispatch(this.#event(input, global, type, path))
  }

  /** Pixi's `propagate`: capture from the root, at the target, bubble back up; a stop ends it. */
  #dispatch(event: Live<N>): void {
    const path = event.path
    const stopped = () =>
      event.propagationStopped || event.propagationImmediatelyStopped
    for (let at = 0; at < path.length - 1 && !stopped(); at++)
      this.#notify(event, path[at]!, CAPTURING)
    if (stopped()) return
    this.#notify(event, event.target!, AT_TARGET)
    for (let at = path.length - 2; at >= 0 && !stopped(); at--)
      this.#notify(event, path[at]!, BUBBLING)
  }

  /**
   * Runs `node`'s handlers for this phase, if it is a target (`static`
   * or `dynamic`): capture handlers capturing and at the target, the
   * others at the target and bubbling. A throwing handler is reported,
   * and the next still runs, as in the DOM.
   */
  #notify(event: Live<N>, node: N, phase: number): void {
    if (node.eventMode !== 'static' && node.eventMode !== 'dynamic') return
    Object.assign(event, { currentTarget: node, eventPhase: phase })
    const run = (handlers: Listeners[ListenerKey]) => {
      for (const handler of [...(handlers ?? [])]) {
        if (event.propagationImmediatelyStopped) return
        try {
          handler(event)
        } catch (error) {
          reportError(error)
        }
      }
    }
    if (phase !== BUBBLING)
      run(node.listeners[`${event.type}capture` as ListenerKey])
    if (phase !== CAPTURING) run(node.listeners[event.type])
  }

  #event(
    input: PointerInput,
    global: Point,
    type: SceneEventType,
    path: N[],
    target: N | null = path.at(-1)!,
  ): Live<N> {
    const { x, y, canvasWidth, canvasHeight, preventDefault, ...data } = input
    const root = this.#root
    const options = this.#options
    return {
      ...data,
      type,
      target,
      currentTarget: target!,
      eventPhase: 0,
      path,
      global,
      detail: 0,
      defaultPrevented: false,
      propagationStopped: false,
      propagationImmediatelyStopped: false,
      preventDefault() {
        this.defaultPrevented = true
        preventDefault?.()
      },
      stopPropagation() {
        this.propagationStopped = true
      },
      stopImmediatePropagation() {
        this.propagationImmediatelyStopped = true
      },
      getLocalPosition: (node) =>
        localPoint(root, node, global, options.hitTest),
    }
  }

  #tracking(pointerId: number): Tracking<N> {
    const known = this.#pointers.get(pointerId)
    if (known) return known
    const made = { over: null, pressed: new Map() }
    this.#pointers.set(pointerId, made)
    return made
  }

  /** Tells the source when the cursor wanted changed: the node's, or `''` for the canvas's own. */
  #showCursor(): void {
    const cursor = this.#cursorWanted ?? ''
    if (cursor === this.#cursorShown) return
    this.#cursorShown = cursor
    this.#source.cursor(cursor)
  }
}

type Point = readonly [number, number]

/** A mouse or a pen: what gets Pixi's `mouse*` events. */
function mouseLike(input: PointerInput): boolean {
  return input.pointerType === 'mouse' || input.pointerType === 'pen'
}

/** The part of a remembered path still in the tree, root first (Pixi's `findMountedTarget`). */
function mounted<N extends Common>(path: N[] | null | undefined): N[] {
  if (!path || path.length === 0) return []
  let end = 1
  while (end < path.length && childrenOf(path[end - 1]!).includes(path[end]!))
    end++
  return path.slice(0, end)
}
