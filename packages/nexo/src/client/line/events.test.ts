/**
 * line's events without a browser: a fake source, a fake module whose
 * nodes are boxes moved by x and y, and a clock moved by hand. The rules
 * are Pixi v8.23's EventBoundary, checked with real values.
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { SHARED_DEFAULTS } from './contract.fixture'
import {
  events,
  type PointerInput,
  type PointerSource,
  type SceneEvent,
  type SceneEventType,
} from './events'
import type { HitTest } from './hit'
import type { Common } from './nodes'
import { on } from './on'
import type { FrameSource } from './ticker'

/** A fake module's node: line's fields, a name, a box `[left, top, right, bottom]` in its own space, children. */
type Box = Common & {
  readonly name: string
  readonly box: readonly [number, number, number, number] | null
  readonly children: Box[]
}

function box(name: string, fields: Partial<Box> = {}): Box {
  return {
    ...SHARED_DEFAULTS,
    filters: [],
    listeners: {},
    name,
    box: null,
    children: [],
    ...fields,
  }
}

/** Boxes are moved by x and y only: a point goes into a node by taking them off. */
const boxes: HitTest<readonly [number, number]> = {
  fromPointer: (x, y) => [x, y],
  toLocal: (node, [x, y]) => [x - node.x, y - node.y],
  toMask: (node, [x, y]) => [x - node.mask!.node.x, y - node.mask!.node.y],
  contains: (node, [x, y]) => {
    const b = (node as Box).box
    return !!b && x >= b[0] && x < b[2] && y >= b[1] && y < b[3]
  },
  toPoint: (probe) => probe,
}

/** A source the test feeds by hand, and the cursors it was asked to show. */
function fakeSource() {
  let take: (input: PointerInput) => void = () => {}
  const cursors: string[] = []
  const source: PointerSource = {
    listen: (given, { signal }) => {
      take = given
      signal.addEventListener('abort', () => (take = () => {}))
    },
    cursor: (cursor) => void cursors.push(cursor),
  }
  let time = 0
  const send = (
    type: PointerInput['type'],
    x: number,
    y: number,
    more: Partial<PointerInput> = {},
  ) =>
    take({
      ...{ type, x, y, canvasWidth: 100, canvasHeight: 100 },
      ...{ client: [x, y], page: [x, y], screen: [x, y], movement: [0, 0] },
      ...{ pointerId: 1, pointerType: 'mouse', isPrimary: true },
      ...{ button: 0, buttons: 0, pressure: 0, tangentialPressure: 0 },
      ...{ tiltX: 0, tiltY: 0, twist: 0, width: 1, height: 1 },
      ...{ altitudeAngle: Math.PI / 2, azimuthAngle: 0 },
      ...{ altKey: false, ctrlKey: false, metaKey: false, shiftKey: false },
      ...{ deltaX: 0, deltaY: 0, deltaZ: 0, deltaMode: 0 },
      timeStamp: (time += 1000), // far apart: no double clicks unless asked
      ...more,
    })
  return { source, send, cursors }
}

/** A clock moved by hand: `at(ms)` runs the waiting frame. */
function manualFrames() {
  let waiting: ((now: number) => void) | undefined
  const frames: FrameSource = {
    request: (callback) => void (waiting = callback),
  }
  const at = (now: number) => {
    const run = waiting
    waiting = undefined
    run?.(now)
  }
  return { frames, at }
}

/** The maps a pointer's tracking (`{ over, pressed }`) went into while `run` ran: what events keeps by pointer. */
function trackingMaps(run: () => void): Map<unknown, unknown>[] {
  const sets = spyOn(Map.prototype, 'set')
  try {
    run()
    return sets.mock.calls.flatMap(([, value], i) =>
      typeof value === 'object' && value !== null && 'pressed' in value
        ? [sets.mock.contexts[i] as Map<unknown, unknown>]
        : [],
    )
  } finally {
    sets.mockRestore()
  }
}

/** Each test's life: handlers and events end with it. */
let stop: AbortController
beforeEach(() => (stop = new AbortController()))
afterEach(() => stop.abort())

/** events on `root` with a fake source, the scene in the canvas's own CSS pixels. */
function start(root: Box, signal = stop.signal) {
  const fake = fakeSource()
  const clock = manualFrames()
  events(fake.source, root, {
    signal,
    view: (x, y) => [x, y],
    hitTest: boxes,
    frames: clock.frames,
  })
  return { ...fake, clock }
}

/** Notes `type:name` (and the phase, with `phases`) for each handler run on these nodes. */
function record(
  nodes: Box[],
  types: SceneEventType[],
  options: { capture?: boolean; phases?: boolean } = {},
) {
  const seen: string[] = []
  for (const node of nodes)
    for (const type of types)
      on(
        node,
        type,
        (event) =>
          seen.push(
            `${event.type}:${node.name}${options.phases ? `:${event.eventPhase}` : ''}`,
          ),
        { signal: stop.signal, capture: options.capture },
      )
  return seen
}

/** root (static) > group (static) > a and b side by side, each 10 × 10. */
function scene() {
  const root = box('root', { eventMode: 'static' })
  const group = box('group', { eventMode: 'static' })
  const a = box('a', { eventMode: 'static', box: [0, 0, 10, 10] })
  const b = box('b', { eventMode: 'static', box: [10, 0, 20, 10], x: 0 })
  group.children.push(a, b)
  root.children.push(group)
  return { root, group, a, b }
}

describe('eventMode, as Pixi means it', () => {
  test('static is a target; passive is not, and its static children are', () => {
    const root = box('root')
    const passive = box('passive', { box: [0, 0, 10, 10] })
    const target = box('target', { eventMode: 'static', box: [20, 0, 30, 10] })
    root.children.push(passive, target)
    const seen = record([root, passive, target], ['pointerdown'])
    const { send } = start(root)
    send('pointerdown', 5, 5)
    send('pointerdown', 25, 5)
    expect(seen).toEqual(['pointerdown:target'])
  })

  test('none ignores the node and everything in it', () => {
    const root = box('root')
    const off = box('off', { eventMode: 'none' })
    const inside = box('inside', { eventMode: 'static', box: [0, 0, 10, 10] })
    off.children.push(inside)
    root.children.push(off)
    const seen = record([inside], ['pointerdown'])
    start(root).send('pointerdown', 5, 5)
    expect(seen).toEqual([])
  })

  test('auto is hit only under a target, and then the target gets it', () => {
    const root = box('root')
    const button = box('button', { eventMode: 'static' })
    const label = box('label', { eventMode: 'auto', box: [0, 0, 10, 10] })
    const loose = box('loose', { eventMode: 'auto', box: [20, 0, 30, 10] })
    button.children.push(label)
    root.children.push(button, loose)
    const targets: (string | undefined)[] = []
    on(button, 'pointerdown', (e) => targets.push((e.target as Box).name), {
      signal: new AbortController().signal,
    })
    const seen = record([label, loose], ['pointerdown'])
    const { send } = start(root)
    send('pointerdown', 5, 5)
    send('pointerdown', 25, 5)
    expect(targets).toEqual(['button'])
    expect(seen).toEqual([])
  })

  test('a static node tests its passive children as static: hit through them, it is the target', () => {
    const root = box('root')
    const button = box('button', { eventMode: 'static' })
    button.children.push(box('art', { box: [0, 0, 10, 10] }))
    root.children.push(button)
    const seen = record([button], ['pointerdown'])
    start(root).send('pointerdown', 5, 5)
    expect(seen).toEqual(['pointerdown:button'])
  })

  test('interactiveChildren false: nothing in it is hit, only its own hitArea', () => {
    const root = box('root')
    const closed = box('closed', {
      eventMode: 'static',
      interactiveChildren: false,
    })
    const inside = box('inside', { eventMode: 'static', box: [0, 0, 10, 10] })
    closed.children.push(inside)
    root.children.push(closed)
    const seen = record([closed, inside], ['pointerdown'])
    const { send } = start(root)
    send('pointerdown', 5, 5)
    expect(seen).toEqual([])
    closed.hitArea = { contains: (x, y) => x < 50 && y < 50 }
    send('pointerdown', 5, 5)
    expect(seen).toEqual(['pointerdown:closed'])
  })

  test('a hidden node is not hit', () => {
    const { root, a } = scene()
    a.visible = false
    const seen = record([a], ['pointerdown'])
    start(root).send('pointerdown', 5, 5)
    expect(seen).toEqual([])
  })
})

describe('capture and bubble', () => {
  test('capture from the root down, the target, then bubbling back up', () => {
    const { root, group, a } = scene()
    const captured = record([root, group, a], ['pointerdown'], {
      capture: true,
      phases: true,
    })
    const bubbled = record([root, group, a], ['pointerdown'], { phases: true })
    const order: string[] = []
    for (const node of [root, group, a]) {
      on(node, 'pointerdown', () => order.push(`${node.name} bubble`), {
        signal: stop.signal,
      })
      on(node, 'pointerdown', () => order.push(`${node.name} capture`), {
        signal: stop.signal,
        capture: true,
      })
    }
    start(root).send('pointerdown', 5, 5)
    expect(captured).toEqual([
      'pointerdown:root:1',
      'pointerdown:group:1',
      'pointerdown:a:2',
    ])
    expect(bubbled).toEqual([
      'pointerdown:a:2',
      'pointerdown:group:3',
      'pointerdown:root:3',
    ])
    expect(order).toEqual([
      'root capture',
      'group capture',
      'a capture',
      'a bubble',
      'group bubble',
      'root bubble',
    ])
  })

  test('stopPropagation ends it after this node; its other handlers still run', () => {
    const { root, group, a } = scene()
    on(group, 'pointerdown', (e) => e.stopPropagation(), {
      signal: stop.signal,
    })
    const seen = record([root, group, a], ['pointerdown'])
    start(root).send('pointerdown', 5, 5)
    expect(seen).toEqual(['pointerdown:a', 'pointerdown:group'])
  })

  test('stopImmediatePropagation ends it now, even this node’s next handler', () => {
    const { root, group, a } = scene()
    on(a, 'pointerdown', (e) => e.stopImmediatePropagation(), {
      signal: stop.signal,
    })
    const seen = record([root, group, a], ['pointerdown'])
    start(root).send('pointerdown', 5, 5)
    expect(seen).toEqual([])
  })

  test('stopped while capturing, the target never gets it', () => {
    const { root, group, a } = scene()
    on(root, 'pointerdown', (e) => e.stopPropagation(), {
      signal: stop.signal,
      capture: true,
    })
    const seen = record([group, a], ['pointerdown'])
    start(root).send('pointerdown', 5, 5)
    expect(seen).toEqual([])
  })

  test('preventDefault reaches the input’s own (the DOM event, on the page)', () => {
    const { root, a } = scene()
    on(a, 'pointerdown', (e) => e.preventDefault(), { signal: stop.signal })
    let prevented = 0
    start(root).send('pointerdown', 5, 5, { preventDefault: () => prevented++ })
    expect(prevented).toBe(1)
  })

  test('a throwing handler is reported, and the next one still runs', () => {
    const { root, a } = scene()
    const reported = spyOn(globalThis, 'reportError').mockImplementation(
      () => {},
    )
    on(
      a,
      'pointerdown',
      () => {
        throw new Error('oops')
      },
      { signal: stop.signal },
    )
    const seen = record([a, root], ['pointerdown'])
    start(root).send('pointerdown', 5, 5)
    expect(reported).toHaveBeenCalledTimes(1)
    expect(seen).toEqual(['pointerdown:a', 'pointerdown:root'])
    reported.mockRestore()
  })
})

describe('over, out, enter and leave', () => {
  const MOVES: SceneEventType[] = [
    'pointerover',
    'pointerout',
    'pointerenter',
    'pointerleave',
  ]

  test('onto a, across to b, then off everything', () => {
    const { root, group, a, b } = scene()
    const seen = record([root, group, a, b], MOVES)
    const { send } = start(root)
    send('pointermove', 5, 5, { pointerType: 'touch' })
    expect(seen.splice(0)).toEqual([
      'pointerover:a',
      'pointerover:group',
      'pointerover:root',
      'pointerenter:a',
      'pointerenter:group',
      'pointerenter:root',
    ])
    send('pointermove', 15, 5, { pointerType: 'touch' })
    expect(seen.splice(0)).toEqual([
      'pointerout:a',
      'pointerout:group',
      'pointerout:root',
      'pointerleave:a', // group and root still hold the pointer
      'pointerover:b',
      'pointerover:group',
      'pointerover:root',
      'pointerenter:b', // so they aren't entered again
    ])
    send('pointermove', 50, 50, { pointerType: 'touch' })
    expect(seen.splice(0)).toEqual([
      'pointerout:b',
      'pointerout:group',
      'pointerout:root',
      'pointerleave:b',
      'pointerleave:group',
      'pointerleave:root',
    ])
  })

  test('a mouse also gets the mouse* ones; leaving the canvas leaves everything', () => {
    const { root, a } = scene()
    const seen = record(
      [a],
      [...MOVES, 'mouseover', 'mouseenter', 'mouseout', 'mouseleave'],
    )
    const { send } = start(root)
    send('pointerover', 5, 5)
    expect(seen.splice(0)).toEqual([
      'pointerover:a',
      'mouseover:a',
      'pointerenter:a',
      'mouseenter:a',
    ])
    send('pointerleave', 50, 5)
    expect(seen).toEqual([
      'pointerout:a',
      'mouseout:a',
      'pointerleave:a',
      'mouseleave:a',
    ])
  })

  test('each pointer is tracked on its own', () => {
    const { root, a, b } = scene()
    const seen = record([a, b], ['pointerenter', 'pointerleave'])
    const { send } = start(root)
    send('pointermove', 5, 5, { pointerId: 1, pointerType: 'touch' })
    send('pointermove', 15, 5, { pointerId: 2, pointerType: 'touch' })
    expect(seen).toEqual(['pointerenter:a', 'pointerenter:b']) // the second finger doesn't take the first off a
  })

  test('enter and leave reach the node only, at the target phase (capture handlers too)', () => {
    const { root, a } = scene()
    const seen = record([root, a], ['pointerenter'], {
      capture: true,
      phases: true,
    })
    start(root).send('pointermove', 5, 5, { pointerType: 'touch' })
    expect(seen).toEqual(['pointerenter:a:2', 'pointerenter:root:2'])
  })
})

describe('presses, clicks and taps', () => {
  const PRESSES: SceneEventType[] = [
    'pointerdown',
    'mousedown',
    'rightdown',
    'touchstart',
    'pointerup',
    'mouseup',
    'rightup',
    'touchend',
    'click',
    'rightclick',
    'tap',
    'pointertap',
  ]

  test('a mouse: down, up, click, pointertap', () => {
    const { root, a } = scene()
    const seen = record([a], PRESSES)
    const { send } = start(root)
    send('pointerdown', 5, 5)
    send('pointerup', 5, 5)
    expect(seen).toEqual([
      'pointerdown:a',
      'mousedown:a',
      'pointerup:a',
      'mouseup:a',
      'click:a',
      'pointertap:a',
    ])
  })

  test('a touch: touchstart, touchend, tap; a pen: only pointertap (Pixi clicks only for a mouse)', () => {
    const { root, a } = scene()
    const seen = record([a], PRESSES)
    const { send } = start(root)
    for (const pointerType of ['touch', 'pen']) {
      send('pointerdown', 5, 5, { pointerType })
      send('pointerup', 5, 5, { pointerType })
    }
    expect(seen).toEqual([
      'pointerdown:a',
      'touchstart:a',
      'pointerup:a',
      'touchend:a',
      'tap:a',
      'pointertap:a',
      'pointerdown:a',
      'mousedown:a',
      'pointerup:a',
      'mouseup:a',
      'pointertap:a',
    ])
  })

  test('the right button: rightdown, rightup, rightclick', () => {
    const { root, a } = scene()
    const seen = record([a], PRESSES)
    const { send } = start(root)
    send('pointerdown', 5, 5, { button: 2 })
    send('pointerup', 5, 5, { button: 2 })
    expect(seen).toEqual([
      'pointerdown:a',
      'rightdown:a',
      'pointerup:a',
      'rightup:a',
      'rightclick:a',
      'pointertap:a',
    ])
  })

  test('clicks closer than 200 ms on the same node count up in detail', () => {
    const { root, a } = scene()
    const details: number[] = []
    on(a, 'click', (e) => details.push(e.detail), { signal: stop.signal })
    const { send } = start(root)
    for (const timeStamp of [1000, 1100, 1150, 1250, 2000]) {
      send('pointerdown', 5, 5, { timeStamp })
      send('pointerup', 5, 5, { timeStamp })
    }
    expect(details).toEqual([1, 2, 3, 4, 1])
  })

  test('two taps in a row count up in detail, though each touch has its own pointerId', () => {
    const { root, a } = scene()
    const details: number[] = []
    on(a, 'tap', (e) => details.push(e.detail), { signal: stop.signal })
    const { send } = start(root)
    for (const [pointerId, timeStamp] of [
      [2, 1000],
      [3, 1100],
    ]) {
      const touch = { pointerId, pointerType: 'touch', timeStamp }
      send('pointerdown', 5, 5, touch)
      send('pointerup', 5, 5, touch)
      send('pointerleave', 5, 5, touch)
    }
    expect(details).toEqual([1, 2])
  })

  test('released on b after pressing a: upoutside on a, the click on what holds both', () => {
    const { root, group, a, b } = scene()
    const seen = record(
      [root, group, a, b],
      ['pointerupoutside', 'mouseupoutside', 'pointertap'],
    )
    const targets: string[] = []
    on(group, 'pointertap', (e) => targets.push((e.target as Box).name), {
      signal: stop.signal,
    })
    const { send } = start(root)
    send('pointerdown', 5, 5)
    send('pointerup', 15, 5)
    expect(seen).toEqual([
      'pointerupoutside:a',
      'mouseupoutside:a',
      'pointertap:group',
      'pointertap:root',
    ])
    expect(targets).toEqual(['group'])
  })

  test('released off the canvas: upoutside on what was pressed and every parent, no up, no click', () => {
    const { root, group, a } = scene()
    const seen = record(
      [root, group, a],
      ['pointerup', 'pointerupoutside', 'pointertap'],
    )
    const { send } = start(root)
    send('pointerdown', 5, 5)
    send('pointerupoutside', 500, 5)
    expect(seen).toEqual([
      'pointerupoutside:a',
      'pointerupoutside:group',
      'pointerupoutside:root',
    ])
  })

  test('a press is forgotten when released: a later release over it clicks nothing', () => {
    const { root, a } = scene()
    const seen = record([a], ['pointertap'])
    const { send } = start(root)
    send('pointerdown', 5, 5)
    send('pointerup', 5, 5)
    send('pointerup', 5, 5) // no press before it
    expect(seen).toEqual(['pointertap:a'])
  })

  test('a cancel goes to what was pressed, wherever it says it is, and bubbles', () => {
    const { root, group, a } = scene()
    const seen = record([root, group, a], ['pointercancel', 'touchcancel'])
    const { send } = start(root)
    send('pointerdown', 5, 5)
    send('pointercancel', 500, 500, { button: -1 }) // a cancel's point and button, per the spec
    expect(seen).toEqual([
      'pointercancel:a',
      'pointercancel:group',
      'pointercancel:root',
    ])
  })

  test('a touch cancel is touchcancel too; the press is forgotten, so no tap after it', () => {
    const { root, a } = scene()
    const seen = record([a], ['pointercancel', 'touchcancel', 'pointertap'])
    const { send } = start(root)
    send('pointerdown', 5, 5, { pointerType: 'touch' })
    send('pointercancel', 5, 5, { pointerType: 'touch', button: -1 })
    send('pointerup', 5, 5, { pointerType: 'touch' })
    expect(seen).toEqual(['pointercancel:a', 'touchcancel:a'])
  })

  test('a cancel with nothing pressed sends nothing (a pointer pressed elsewhere on the page)', () => {
    const { root, a } = scene()
    const seen = record([root, a], ['pointercancel'])
    start(root).send('pointercancel', 5, 5, { button: -1 })
    expect(seen).toEqual([])
  })

  test('a touch cancelled off the canvas (a scroll beside it) is forgotten: nothing stays kept for its id', () => {
    const { root } = scene()
    const tracked = trackingMaps(() =>
      start(root).send('pointercancel', 500, 500, {
        pointerType: 'touch',
        pointerId: 7,
        button: -1,
      }),
    )
    expect(tracked.length).toBeGreaterThan(0)
    for (const pointers of tracked) expect(pointers.size).toBe(0)
  })

  test('a touch cancelled over a node off the canvas leaves it, as the browser sends pointerout and pointerleave after a cancel, and is forgotten', () => {
    const { root } = scene()
    const far = box('far', { eventMode: 'static', box: [200, 200, 300, 300] })
    root.children.push(far)
    const seen = record([far], ['pointerout', 'pointerleave'])
    const touch = { pointerType: 'touch', pointerId: 7 }
    const tracked = trackingMaps(() => {
      const { send } = start(root)
      send('pointermove', 250, 250, touch) // the document's moves reach the scene off the canvas too
      send('pointercancel', 250, 250, { ...touch, button: -1 })
    })
    expect(seen).toEqual(['pointerout:far', 'pointerleave:far'])
    for (const pointers of tracked) expect(pointers.size).toBe(0)
  })
})

describe('contextmenu', () => {
  test('goes to what is under the pointer, and bubbles', () => {
    const { root, group, b } = scene()
    const seen = record([root, group, b], ['contextmenu'])
    start(root).send('contextmenu', 15, 5, { button: 2 })
    expect(seen).toEqual([
      'contextmenu:b',
      'contextmenu:group',
      'contextmenu:root',
    ])
  })

  test('preventDefault reaches the input’s own: the browser’s menu stays shut', () => {
    const { root, a } = scene()
    on(a, 'contextmenu', (event) => event.preventDefault(), {
      signal: stop.signal,
    })
    let prevented = 0
    start(root).send('contextmenu', 5, 5, {
      button: 2,
      preventDefault: () => prevented++,
    })
    expect(prevented).toBe(1)
  })
})

describe('the DOM’s points and a pen’s angles', () => {
  test('client, page, screen, movement and the angles come as the input has them', () => {
    const { root, a } = scene()
    const got: SceneEvent[] = []
    on(a, 'pointerdown', (event) => void got.push(event), {
      signal: stop.signal,
    })
    start(root).send('pointerdown', 5, 5, {
      client: [105, 205],
      page: [105, 1205],
      screen: [1105, 1405],
      movement: [3, -2],
      altitudeAngle: 0.5,
      azimuthAngle: 1.25,
    })
    const { global, client, page, screen, movement } = got[0]!
    expect({ global, client, page, screen, movement }).toEqual({
      global: [5, 5],
      client: [105, 205],
      page: [105, 1205],
      screen: [1105, 1405],
      movement: [3, -2],
    })
    expect([got[0]!.altitudeAngle, got[0]!.azimuthAngle]).toEqual([0.5, 1.25])
  })
})

describe('the hit test', () => {
  test('the topmost wins: higher zIndex, then the one added later', () => {
    const root = box('root')
    const under = box('under', { eventMode: 'static', box: [0, 0, 10, 10] })
    const over = box('over', { eventMode: 'static', box: [0, 0, 10, 10] })
    root.children.push(under, over)
    const seen = record([under, over], ['pointerdown'])
    const { send } = start(root)
    send('pointerdown', 5, 5)
    under.zIndex = 1
    send('pointerdown', 5, 5)
    expect(seen).toEqual(['pointerdown:over', 'pointerdown:under'])
  })

  test('hitArea replaces the shape: smaller hides, larger reaches past it', () => {
    const { root, a } = scene()
    const seen = record([a], ['pointerdown'])
    const { send } = start(root)
    a.hitArea = { contains: (x, y) => x < 2 && y < 2 }
    send('pointerdown', 5, 5)
    a.hitArea = { contains: (x, y) => x < 100 && y < 100 }
    send('pointerdown', 50, 50)
    expect(seen).toEqual(['pointerdown:a'])
  })

  test('a point outside the mask doesn’t hit, inside does; inverse the other way round', () => {
    const { root, a } = scene()
    a.mask = { node: box('mask', { box: [0, 0, 5, 10] }) }
    const seen = record([a], ['pointerdown'])
    const { send } = start(root)
    send('pointerdown', 2, 5)
    send('pointerdown', 7, 5)
    a.mask = { node: box('mask', { box: [0, 0, 5, 10] }), inverse: true }
    send('pointerdown', 2, 5)
    send('pointerdown', 7, 5)
    expect(seen).toEqual(['pointerdown:a', 'pointerdown:a'])
  })

  test('a group mask counts every visible node in it', () => {
    const { root, a } = scene()
    const shape = box('shape')
    shape.children.push(
      box('left', { box: [0, 0, 2, 10] }),
      box('right', { box: [8, 0, 10, 10], visible: false }),
    )
    a.mask = { node: shape }
    const seen = record([a], ['pointerdown'])
    const { send } = start(root)
    send('pointerdown', 1, 5)
    send('pointerdown', 9, 5)
    expect(seen).toEqual(['pointerdown:a'])
  })

  test('the event carries the point in scene pixels, and in any node’s own space', () => {
    const { root, group, a } = scene()
    group.x = 100
    let event: SceneEvent | undefined
    on(a, 'pointerdown', (e) => void (event = e), { signal: stop.signal })
    start(root).send('pointerdown', 104, 6)
    expect(event!.global).toEqual([104, 6])
    expect(event!.getLocalPosition(group)).toEqual([4, 6])
    expect(event!.path.map((n) => (n as Box).name)).toEqual([
      'root',
      'group',
      'a',
    ])
    expect(() => event!.getLocalPosition(box('stray'))).toThrow(
      "line: getLocalPosition takes a node under the root events reads; this one isn't there",
    )
  })

  test('view maps the canvas point into the scene', () => {
    const { root, a } = scene()
    const seen: (readonly [number, number])[] = []
    on(a, 'pointerdown', (e) => void seen.push(e.global), {
      signal: stop.signal,
    })
    const fake = fakeSource()
    events(fake.source, root, {
      signal: stop.signal,
      view: (x, y, width, height) => [(x / width) * 10, (y / height) * 10],
      hitTest: boxes,
      frames: manualFrames().frames,
    })
    fake.send('pointerdown', 50, 25, { canvasWidth: 100, canvasHeight: 50 })
    expect(seen).toEqual([[5, 5]])
  })
})

describe('moves', () => {
  test('global moves reach every target, hit or not, after the move itself', () => {
    const { root, group, a, b } = scene()
    const seen = record(
      [root, group, a, b],
      ['pointermove', 'globalpointermove', 'globalmousemove'],
    )
    start(root).send('pointermove', 5, 5)
    expect(seen).toEqual([
      'pointermove:a',
      'pointermove:group',
      'pointermove:root',
      'globalpointermove:root',
      'globalmousemove:root',
      'globalpointermove:group',
      'globalmousemove:group',
      'globalpointermove:a',
      'globalmousemove:a',
      'globalpointermove:b',
      'globalmousemove:b',
    ]) // Pixi's order: collected children first, topmost first, then sent from the last collected
  })

  test('global moves reach a node its hitArea prunes and the nodes below the hit; a dynamic one in there keeps still moves coming', () => {
    const root = box('root', { eventMode: 'static' })
    const under = box('under', { eventMode: 'static', box: [0, 0, 10, 10] })
    const top = box('top', { eventMode: 'static', box: [0, 0, 10, 10] })
    const inside = box('inside', { eventMode: 'dynamic', box: [0, 0, 10, 10] })
    const pruned = box('pruned', {
      hitArea: { contains: () => false },
      children: [inside],
    })
    root.children.push(under, top, pruned) // pruned on top, then top, then under
    const seen = record(
      [root, under, top, inside],
      ['pointermove', 'globalpointermove'],
    )
    const { send, clock } = start(root)
    send('pointermove', 5, 5)
    expect(seen).toEqual([
      'pointermove:top',
      'pointermove:root',
      'globalpointermove:root',
      'globalpointermove:under',
      'globalpointermove:top',
      'globalpointermove:inside',
    ])
    seen.length = 0
    clock.at(0)
    for (let now = 16; now <= 1000; now += 16) clock.at(now)
    expect(seen.filter((s) => s === 'pointermove:top').length).toBeGreaterThan(
      0,
    ) // still moves come; their pace is the next test's
  })

  test('a still pointer over a dynamic node gets a move every 10/60 s; a static one gets none', () => {
    const { root, a } = scene()
    const seen = record([a], ['pointermove'])
    const { send, clock } = start(root)
    send('pointermove', 5, 5)
    seen.length = 0
    clock.at(0) // the first frame counts 1/60 s
    for (let now = 16; now <= 400; now += 16) clock.at(now)
    expect(seen).toEqual([])
    a.eventMode = 'dynamic'
    send('pointermove', 5, 5) // the hit test meets it now; a real move skips the next still one
    seen.length = 0
    for (let now = 416; now <= 1000; now += 16) clock.at(now)
    expect(seen).toEqual(['pointermove:a', 'pointermove:a'])
  })

  test('a still pointer that left the canvas gets no more moves, nor an over again', () => {
    const { root, a } = scene()
    a.eventMode = 'dynamic'
    const seen = record(
      [a],
      ['pointerover', 'pointermove', 'globalpointermove'],
    )
    const { send, clock } = start(root)
    send('pointermove', 5, 5, { pointerType: 'pen' })
    send('pointerleave', 5, 5, { pointerType: 'pen' })
    send('pointermove', 500, 500, { pointerType: 'pen' }) // on the page beside it: the document's moves come too
    seen.length = 0
    clock.at(0)
    for (let now = 16; now <= 600; now += 16) clock.at(now)
    expect(seen).toEqual([])
  })

  test('the cursor follows the hovered node’s, the canvas’s own off it', () => {
    const { root, a } = scene()
    a.cursor = 'pointer'
    const { send, cursors } = start(root)
    send('pointermove', 5, 5)
    send('pointermove', 6, 5)
    send('pointermove', 50, 50)
    send('pointermove', 5, 5, { pointerType: 'touch' }) // only a mouse or a pen moves it
    expect(cursors).toEqual(['pointer', ''])
  })

  test('wheel goes to what is under the pointer, with its deltas', () => {
    const { root, a } = scene()
    const deltas: number[] = []
    on(a, 'wheel', (e) => deltas.push(e.deltaY), { signal: stop.signal })
    start(root).send('wheel', 5, 5, { deltaY: 120 })
    expect(deltas).toEqual([120])
  })
})

describe('on', () => {
  test('puts the handler in listeners, in sight; the signal takes it out', () => {
    const node = box('node')
    const life = new AbortController()
    const handler = () => {}
    on(node, 'pointertap', handler, { signal: life.signal })
    on(node, 'pointerdown', handler, { signal: life.signal, capture: true })
    expect(node.listeners).toEqual({
      pointertap: [handler],
      pointerdowncapture: [handler],
    })
    life.abort()
    expect(node.listeners).toEqual({})
  })

  test('an aborted signal adds nothing; a global move with capture is refused', () => {
    const node = box('node')
    on(node, 'pointertap', () => {}, { signal: AbortSignal.abort() })
    expect(node.listeners).toEqual({})
    expect(() =>
      on(node, 'globalpointermove', () => {}, {
        signal: stop.signal,
        capture: true,
      }),
    ).toThrow(
      'line: globalpointermove has no capture phase; every target gets it once, so leave capture out',
    )
  })

  test('stopping events stops reading: nothing more is sent', () => {
    const { root, a } = scene()
    const seen = record([a], ['pointerdown'])
    const reading = new AbortController()
    const { send } = start(root, reading.signal)
    reading.abort()
    send('pointerdown', 5, 5)
    expect(seen).toEqual([])
  })
})

describe('types', () => {
  test('a handler written by hand in listeners gets typed nodes, as on() gives', () => {
    const node = box('a')
    // @ts-expect-error: a node has no field `texure`
    node.listeners.pointertap = [(event) => event.currentTarget.texure]
    expect(node.listeners.pointertap).toHaveLength(1)
  })

  test('a hit test written without its probe type still checks its probe', () => {
    // Types only: never called.
    const typeCheck = (): HitTest => ({
      fromPointer: (x, y) => ({ origin: [x, y] }),
      // @ts-expect-error: the probe is unknown until the module says what it is
      toLocal: (_node, ray) => ray.orign,
      toMask: (_node, ray) => ray,
      contains: () => false,
      toPoint: () => [0, 0],
    })
    expect(typeCheck).toBeFunction()
  })
})
