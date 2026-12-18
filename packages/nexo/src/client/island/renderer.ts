import type {
  AnyBackend,
  Flush,
  Handle,
  HeldBackend,
  HeldBatch,
  PixelGrid,
  StencilStep,
} from './backend'
import type { Cached } from './cache'
import type { Target } from './filtered'
import type { Matrix } from './matrix'
import type { Node } from './nodes'
import { framingOf, type PixelPerfect } from './pixel-perfect'
import { checkedCurveTolerance, DEFAULT_CURVE_TOLERANCE } from './vector/mesh'

/** The batches a scene draws with: plain textures, signed-distance text, and small smooth graphics moved into one, those with dashes into one of their own (its vertices and pixels carry them), so solid ones don't pay for them. */
export type BatchKind = 'plain' | 'sdf' | 'smooth' | 'dashedSmooth'

/** What draws scenes on one GPU: what you gave it. Its drawing state is island's own, kept apart. */
export interface Renderer {
  readonly backend: AnyBackend
  /**
   * Real pixels per scene pixel: the scene is written in CSS pixels. A
   * plain field read on every draw: cable's `fitCanvas(canvas, { signal,
   * renderer })` keeps it at `devicePixelRatio`, or set it yourself. With
   * `pixelPerfect` it is not read: the zoom follows the target's size,
   * which `fitCanvas` already keeps in real pixels.
   */
  resolution: number
  /**
   * How far curves' segments may stray from them on screen, in real
   * pixels, for every graphics node whose own `curveTolerance` is `null`.
   * A plain field read on every draw, as `resolution`: a change makes
   * those nodes' triangles again at the next draw, and going back finds
   * the old ones.
   */
  curveTolerance: number
}

/** Where a target sits in the draw's whole target: see `Drawing.inWhole`. */
export interface InWhole {
  readonly x: number
  readonly y: number
  readonly scale: number
  readonly width: number
  readonly height: number
}

/** A renderer's inside: its batches made when first needed, and what it is drawing now. Not public. */
export interface Drawing {
  readonly backend: HeldBackend
  readonly gpu: unknown
  readonly signal: AbortSignal
  readonly capacity: number
  /** Real pixels per scene pixel in the draw under way: the renderer's `resolution`, or pixelPerfect's zoom. */
  resolution: number
  readonly roundPixels: boolean
  readonly pixelPerfect: PixelPerfect | undefined
  /** How far curves' segments may stray on screen in the draw under way, for graphics nodes whose own `curveTolerance` is `null`: the renderer's. */
  curveTolerance: number
  /** The grid the draw under way snaps vertices to, if any. */
  grid: PixelGrid | undefined
  readonly batches: Map<BatchKind, HeldBatch>
  /**
   * What the renderer made itself, by the node or source it is for:
   * textures (text, font atlases), particles' buffers, what a paint reads.
   * What it made for a node has a `life` of its own: `release` aborts it.
   */
  readonly made: WeakMap<object, unknown>
  /**
   * Gradients' painted strips, by their stops (as JSON): gradients with
   * the same stops share one, linear or radial, wherever each is placed.
   * In the order they were last used, the least recent first: past
   * `GRADIENT_STRIPS_KEPT`, the least recent that no recording reads and
   * the draw under way didn't use is freed.
   */
  readonly gradients: Map<string, GradientStrip>
  /** How many draws (`drawFramed`: a `draw`, a `generateTexture`) have started, this one included: which draw a gradient strip was last used in. */
  draws: number
  /**
   * The textures of nodes with `cacheAsTexture`, by node: a map, not
   * weak, so each draw can free those whose node turned theirs off.
   */
  readonly caches: Map<Node, Cached>
  /** The batch drawn into now; another kind draws it first, so the order holds. */
  active: BatchKind | null
  /** Where the draw under way goes: the surface when `undefined`. */
  target: Target | undefined
  /**
   * The draw's whole target, `[left, top, right, bottom]` in the pixels
   * of the target drawn into now: inside a filter's lent target, moved
   * and scaled as the node is. A filter's area is clipped to it, so a
   * nested one is clipped where it would be alone, not to its parent's
   * lent target (as Pixi clips to the root viewport).
   */
  viewport: Box
  /**
   * Where the target drawn into now sits in the draw's whole target (the
   * surface, a target given to draw, a cache's texture): the whole's
   * pixel at this target's corner (`x`, `y`), how many of this target's
   * pixels make one of the whole's (`scale`), and the whole's size.
   * Inside a filter's lent target it moves as `viewport` does; a filter
   * hands it to its passes as `uGlobalFrame`.
   */
  inWhole: InWhole
  /**
   * How the leaves about to be drawn mix and mask; a change draws the
   * batch first. Written field by field, never replaced: every leaf
   * sets it, and a new object for each one is garbage every frame.
   */
  readonly wanted: DrawState
  /** How what the active batch holds will be drawn: written field by field, as `wanted`. */
  readonly held: DrawState
  /** The stencil level shown now (0: no mask). */
  level: number
  /** How many inverse masks are open around what is drawn now. */
  openInverseMasks: number
  /** How many groups the draw is inside of that say `cullableChildren: false`: inside any, nothing is skipped. */
  uncullableGroupsAround: number
  /** While a mask's shape is written into the stencil: how. */
  masking: StencilStep | undefined
  /**
   * While nodes are walked but not drawn (a filtered node measured, or
   * `prepare`): the box `[left, top, right, bottom]` they grow. Nothing
   * is culled then, and a cached node is walked into.
   */
  measuring: Box | null
  /**
   * While a render group is recorded: the recording its leaves go into
   * now (`null` until the first, and after a node drawn live cuts it),
   * what frees it, the group's world, which curves are rounded for, and
   * the recording's own life, which a leaf ends when what it is drawn
   * from is freed.
   */
  recording: RecordingNow | null
  /** Where filters borrow their targets, made when first needed. */
  pool: Handle<'pool'> | undefined
  /** How many of each resource it holds now: one more as each is made, one less as its signal frees it. */
  readonly counts: Resources
}

/** A gradient's painted strip: its texture, freed by `life`, how many recordings read it now (one they read is kept: they draw it without asking for it again), and the draw that last used it (kept through that draw: its batch may not have drawn it yet). */
export interface GradientStrip {
  readonly texture: unknown
  readonly life: AbortController
  pins: number
  usedInDraw: number
}

/** A render group's recording under way (see `Drawing.recording`). */
export interface RecordingNow {
  current: Handle<'recording'> | null
  /** What `current` records: triangles, or smooth shapes, solid or with dashes (each kind its own run). */
  kind: 'plain' | 'smooth' | 'dashedSmooth' | null
  /** Seals `current` as a run of the group and starts none: what another kind of leaf, or one drawn live, does first. */
  readonly cut: () => void
  readonly signal: AbortSignal
  readonly outer: Matrix
  readonly life: AbortController
}

/**
 * What a renderer holds on the GPU now, made by itself for the nodes it
 * drew (see `resourcesOf`).
 */
export interface Resources {
  /** Texts painted by the browser, and bitmap fonts' atlases. */
  textures: number
  /** Graphics kept on the GPU (`batchMode`), one for each size drawn, and render groups' recordings, one for each run between children drawn live. */
  recordings: number
  /** The textures of nodes with `cacheAsTexture`. */
  framebuffers: number
  /** Particle containers' buffers, one set per container. */
  particleBuffers: number
  /** Gradient strips painted, one for each set of stops: 256 at most, unless recordings read more. */
  gradients: number
}

/** Surface pixels a node covers: `[left, top, right, bottom]`. */
export type Box = [number, number, number, number]

/** How a batch is drawn: its blend, and its part in a mask. */
export interface DrawState {
  blend: NonNullable<Flush['blend']>
  stencil: StencilStep | undefined
}

export interface RendererOptions<Gpu> {
  readonly signal: AbortSignal
  /** The GPU library's functions, as a value: `import * as cable from '@nexoamigos/nexo/cable'`. */
  readonly backend: AnyBackend<Gpu>
  /** Real pixels per scene pixel to start with (the renderer's `resolution` field, changeable); 1 by default. */
  readonly resolution?: number
  /** Quads drawn per call at most: 10 000 by default. */
  readonly capacity?: number
  /** Every vertex rounded to a whole target pixel, as Pixi's `roundPixels`: pixel art never lands between two. Off by default. */
  readonly roundPixels?: boolean
  /**
   * The scene in reference pixels at a whole zoom, as Unity's Pixel
   * Perfect Camera (see `PixelPerfect`). It sets the zoom itself: leave
   * `resolution` out.
   */
  readonly pixelPerfect?: PixelPerfect
  /**
   * How far curves' segments may stray from them on screen to start
   * with (the renderer's `curveTolerance` field, changeable), in real
   * pixels, for every graphics node whose own `curveTolerance` is `null`:
   * circles, ellipses, arcs, round corners and Bézier curves. 0.25 by
   * default; smaller is rounder and costs more triangles.
   */
  readonly curveTolerance?: number
}

/**
 * What draws scenes on `gpu`, until `signal` aborts. island imports no GPU
 * library: the one it draws with arrives here, as a value.
 *
 *   import * as cable from '@nexoamigos/nexo/cable'
 *   const view = renderer(gpu, { signal, backend: cable })
 */
export function renderer<Gpu>(
  gpu: Gpu,
  options: RendererOptions<Gpu>,
): Renderer {
  const { backend, signal } = options
  const resolution = checkedResolution(options.resolution ?? 1)
  const capacity = options.capacity ?? 10_000
  const pixelPerfect = checkedPixelPerfect(options)
  const roundPixels = options.roundPixels ?? false
  const curveTolerance = checkedCurveTolerance(
    options.curveTolerance ?? DEFAULT_CURVE_TOLERANCE,
  )
  const view: Renderer = { backend, resolution, curveTolerance }
  // its own values become handles here, once: island can't pass one kind where another goes
  const given = { backend: backend as HeldBackend, gpu, signal, capacity }
  const pixels = { pixelPerfect, roundPixels }
  drawings.set(view, { ...given, ...pixels, ...nothingYet() })
  return view
}

/** Each renderer's inside, out of the object you hold. */
const drawings = new WeakMap<Renderer, Drawing>()

/** The inside of a renderer made by `renderer`. */
export function drawingOf(view: Renderer): Drawing {
  const drawing = drawings.get(view)
  if (drawing) return drawing
  throw new Error('island: draw takes a renderer made by renderer(gpu, { … })')
}

/** A renderer's own state before its first draw. */
function nothingYet() {
  const active = null as BatchKind | null
  const plain = (): DrawState => ({ blend: 'normal', stencil: undefined })
  return {
    batches: new Map(),
    made: new WeakMap<object, unknown>(),
    caches: new Map<Node, Cached>(),
    gradients: new Map<string, GradientStrip>(),
    draws: 0,
    ...{ active, target: undefined as Target | undefined },
    ...{ wanted: plain(), held: plain() },
    viewport: [0, 0, 0, 0] as Box, // each draw sets it
    inWhole: { x: 0, y: 0, scale: 1, width: 0, height: 0 } as InWhole, // each draw sets it
    ...{ level: 0, openInverseMasks: 0, uncullableGroupsAround: 0 },
    masking: undefined,
    ...{ measuring: null as Box | null, pool: undefined },
    recording: null as RecordingNow | null,
    grid: undefined as PixelGrid | undefined,
    resolution: 1, // each draw sets it
    curveTolerance: DEFAULT_CURVE_TOLERANCE, // each draw sets it
    counts: {
      ...{ textures: 0, recordings: 0, framebuffers: 0 },
      ...{ particleBuffers: 0, gradients: 0 },
    },
  }
}

/**
 * How many of each resource `view` holds on the GPU now: what it made
 * for the nodes it drew, until each is freed (by `release`, a change
 * that makes another, or the renderer's end). A scene that keeps
 * dropping nodes it drew and growing here holds what it no longer shows.
 *
 *   resourcesOf(view) // { textures: 3, recordings: 1, framebuffers: 0, particleBuffers: 0, gradients: 2 }
 */
export function resourcesOf(view: Renderer): Resources {
  return { ...drawingOf(view).counts }
}

/**
 * Frees what `view` made for `node` and everything in it, its mask's node
 * included: texts' textures, graphics' and render groups' recordings, particles' buffers,
 * `cacheAsTexture` textures. Without it, what the renderer made for a
 * node you drop stays until the renderer ends: release it as you remove
 * it. Drawn again, the node gets all of it made again, and a render
 * group that recorded it records itself again. Gradients' strips stay
 * (equal ones share theirs; the least recently used are freed past
 * 256), and so do bitmap fonts' atlases (freed with the font).
 *
 *   add(stage, enemy, { signal })
 *   signal.addEventListener('abort', () => release(view, enemy), { once: true })
 */
export function release(view: Renderer, node: Node): void {
  const drawing = drawingOf(view)
  const free = (each: Node) => {
    const made = drawing.made.get(each) as { life: AbortController } | undefined
    made?.life.abort()
    drawing.made.delete(each)
    drawing.caches.get(each)?.life.abort()
    drawing.caches.delete(each)
    if (each.mask) free(each.mask.node)
    if (each.kind === 'group') for (const child of each.children) free(child)
  }
  free(node)
}

/** Counts one more `kind` in `view`, until `signal`, the one it was made with, frees it. */
export function counted(
  view: Drawing,
  kind: keyof Resources,
  signal: AbortSignal,
): void {
  view.counts[kind]++
  signal.addEventListener('abort', () => view.counts[kind]--, { once: true })
}

/** The batch of `kind`, after drawing the one in use if it's another kind. */
export function batchFor(
  view: Drawing,
  kind: BatchKind,
): HeldBatch | Handle<'recording'> {
  const now = view.recording
  if (now) {
    // a render group's leaves go into its recording, drawn later under the group's blend and mask; smooth shapes into one of their own, a run apart
    const recorded =
      kind === 'smooth' || kind === 'dashedSmooth' ? kind : 'plain'
    if (now.current !== null && now.kind !== recorded) now.cut()
    if (now.current === null) {
      const { backend, gpu } = view
      const options = { signal: now.signal }
      now.current =
        recorded === 'plain'
          ? backend.recording(gpu, options)
          : backend.smoothRecording(gpu, {
              ...options,
              dashes: recorded === 'dashedSmooth',
            })
      now.kind = recorded
      counted(view, 'recordings', now.signal)
    }
    return now.current
  }
  const { held, wanted } = view
  // target and grid aren't compared: whoever changes them flushes and sets
  // active = null (drawnInto, draw's finally), so the next leaf starts a run here
  if (view.active !== kind || !same(held, wanted)) {
    drawActive(view)
    held.blend = wanted.blend
    held.stencil = wanted.stencil
    // a new run: every flush of it, the one a full batch makes by itself too, draws where and how it was started
    const { blend, stencil } = held
    const draw = { target: view.target, blend, stencil, pixelGrid: view.grid }
    batchOf(view, kind).draw = draw
  }
  view.active = kind
  return batchOf(view, kind)
}

/** The renderer's batch of `kind`, made (with its shader) the first time it is asked for. */
export function batchOf(view: Drawing, kind: BatchKind): HeldBatch {
  return view.batches.get(kind) ?? madeBatch(view, kind)
}

function same(a: DrawState, b: DrawState): boolean {
  const [s, t] = [a.stencil, b.stencil]
  const stencils =
    s === t || (!!s && !!t && s.mode === t.mode && s.level === t.level)
  return a.blend === b.blend && stencils
}

/** Draws what the batch in use holds, where its run was started (its `draw`). */
export function drawActive(view: Drawing): void {
  if (view.active === null) return
  view.backend.flush(view.batches.get(view.active)!)
}

function madeBatch(view: Drawing, kind: BatchKind): HeldBatch {
  const { capacity, signal } = view
  if (kind === 'smooth' || kind === 'dashedSmooth') {
    const dashes = kind === 'dashedSmooth'
    const made = view.backend.smoothBatch(view.gpu, {
      capacity,
      signal,
      dashes,
    })
    view.batches.set(kind, made)
    return made
  }
  const fragment = kind === 'sdf' ? view.backend.SDF_FRAGMENT : undefined
  const made = view.backend.batch(view.gpu, { capacity, signal, fragment })
  view.batches.set(kind, made)
  return made
}

/** Writing a mask, how; inside masks, test the level shown; else no stencil at all. */
export function stencilNow(view: Drawing): StencilStep | undefined {
  if (view.masking) return view.masking
  const open = view.level > 0 || view.openInverseMasks > 0
  return open ? { mode: 'test', level: view.level } : undefined
}

/** A resolution is a number above 0: checked when the renderer is made, and on each draw, since it can change. */
export function checkedResolution(resolution: number): number {
  if (Number.isFinite(resolution) && resolution > 0) return resolution
  throw new RangeError(
    `island: resolution is ${resolution}; it's a number above 0, such as devicePixelRatio`,
  )
}

/** Real pixels per scene pixel a draw on the surface uses: pixelPerfect's zoom, or else the renderer's `resolution`. */
export function drawScaleOf(view: Renderer): number {
  return drawRootOf(view)[0]
}

/**
 * Where a draw on the surface puts the scene: scaled by its draw scale
 * and, with pixelPerfect, moved to the corner of its centred area. A
 * scene drawn apart is a whole number of pixels lower in the lent target,
 * which moves no vertex off the grid it snaps to.
 */
export function drawRootOf(view: Renderer): Matrix {
  const { pixelPerfect, backend, gpu } = drawingOf(view)
  if (!pixelPerfect) {
    const r = checkedResolution(view.resolution)
    return [r, 0, 0, r, 0, 0]
  }
  const { scale: k, origin } = framingOf(pixelPerfect, backend.targetSize(gpu))
  return [k, 0, 0, k, origin[0], origin[1]]
}

/** pixelPerfect's reference resolution is whole pixels above 0, and the zoom is its own: no `resolution` beside it. */
function checkedPixelPerfect(
  options: RendererOptions<unknown>,
): PixelPerfect | undefined {
  const settings = options.pixelPerfect
  if (!settings) return undefined
  if (options.resolution !== undefined)
    throw new Error(
      'island: pixelPerfect sets its own zoom; leave resolution out',
    )
  const whole = settings.referenceResolution.every(
    (side) => Number.isInteger(side) && side > 0,
  )
  if (whole) return settings
  throw new RangeError(
    `island: pixelPerfect.referenceResolution is [${settings.referenceResolution}]; it's two whole numbers above 0, such as [320, 180]`,
  )
}
