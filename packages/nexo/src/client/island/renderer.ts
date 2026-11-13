import type { Flush, QuadBackend, StencilStep } from './backend'

/** The batches a scene draws with: plain textures, and signed-distance text. */
export type BatchKind = 'plain' | 'sdf'

/** What draws scenes on one GPU: what you gave it. Its drawing state is island's own, kept apart. */
export interface Renderer {
  readonly backend: QuadBackend<any, any, any, any>
  /** Real pixels per scene pixel: the scene is written in CSS pixels. */
  readonly resolution: number
}

/** A renderer's inside: its batches made when first needed, and what it is drawing now. Not public. */
export interface Drawing {
  readonly backend: QuadBackend<any, any, any, any>
  readonly gpu: unknown
  readonly signal: AbortSignal
  readonly capacity: number
  /** Real pixels per scene pixel: the scene is written in CSS pixels. */
  readonly resolution: number
  readonly batches: Map<BatchKind, unknown>
  /** Textures the renderer made itself (text, font atlases), by what they show. */
  readonly made: WeakMap<object, unknown>
  /** The batch drawn into now; another kind draws it first, so the order holds. */
  active: BatchKind | null
  /** Where the draw under way goes. */
  target: unknown
  /** How the leaves about to be drawn mix and mask; a change draws the batch first. */
  wanted: DrawState
  /** How what the active batch holds will be drawn. */
  held: DrawState
  /** The stencil level shown now (0: no mask), and how many inverse masks are open. */
  level: number
  inverted: number
  /** While a mask's shape is written into the stencil: how. */
  masking: StencilStep | undefined
  /** While a filtered node is measured, not drawn: the box `[left, top, right, bottom]` it grows. */
  measuring: Box | null
  /** Where filters borrow their targets, made when first needed. */
  pool: unknown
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
  readonly backend: QuadBackend<Gpu, any, any, any>
  /** Real pixels per scene pixel: `devicePixelRatio` on a HiDPI screen (with cable's `fitCanvas`); 1 by default. */
  readonly resolution?: number
  /** Quads drawn per call at most: 10 000 by default. */
  readonly capacity?: number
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
  const view: Renderer = { backend, resolution }
  const given = { backend, gpu, signal, capacity, resolution }
  drawings.set(view, { ...given, ...nothingYet() })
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
    ...{ active, target: undefined, wanted: plain(), held: plain() },
    ...{ level: 0, inverted: 0, masking: undefined },
    ...{ measuring: null as Box | null, pool: undefined as unknown },
  }
}

/** The batch of `kind`, after drawing the one in use if it's another kind. */
export function batchFor(view: Drawing, kind: BatchKind): unknown {
  if (view.active !== kind || !same(view.held, view.wanted)) drawActive(view)
  view.active = kind
  view.held = { ...view.wanted }
  return view.batches.get(kind) ?? madeBatch(view, kind)
}

function same(a: DrawState, b: DrawState): boolean {
  const [s, t] = [a.stencil, b.stencil]
  const stencils =
    s === t || (!!s && !!t && s.mode === t.mode && s.level === t.level)
  return a.blend === b.blend && stencils
}

/** Draws what the batch in use holds, into the draw's target. */
export function drawActive(view: Drawing): void {
  if (view.active === null) return
  const { blend, stencil } = view.held
  const options = { target: view.target, blend, stencil }
  view.backend.flush(view.batches.get(view.active), options)
}

function madeBatch(view: Drawing, kind: BatchKind): unknown {
  const { capacity, signal } = view
  const fragment = kind === 'sdf' ? view.backend.SDF_FRAGMENT : undefined
  const made = view.backend.batch(view.gpu, { capacity, signal, fragment })
  view.batches.set(kind, made)
  return made
}

/** Writing a mask, how; inside masks, test the level shown; else no stencil at all. */
export function stencilNow(view: Drawing): StencilStep | undefined {
  if (view.masking) return view.masking
  const open = view.level > 0 || view.inverted > 0
  return open ? { mode: 'test', level: view.level } : undefined
}

function checkedResolution(resolution: number): number {
  if (Number.isFinite(resolution) && resolution > 0) return resolution
  throw new RangeError(
    `island: resolution is ${resolution}; it's a number above 0, such as devicePixelRatio`,
  )
}
