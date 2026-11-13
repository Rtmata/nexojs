import type { QuadBackend } from './backend'

/** The batches a scene draws with: plain textures, and signed-distance text. */
export type BatchKind = 'plain' | 'sdf'

/** What draws scenes: the backend's functions, its batches made when first needed, and what it is drawing now. */
export interface Renderer {
  readonly backend: QuadBackend<any, any, any>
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
}

export interface RendererOptions<Gpu> {
  readonly signal: AbortSignal
  /** The GPU library's functions, as a value: `import * as cable from '@nexoamigos/nexo/cable'`. */
  readonly backend: QuadBackend<Gpu, any, any>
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
  return { backend, gpu, signal, capacity, resolution, ...nothingYet() }
}

/** A renderer's own state before its first draw. */
function nothingYet() {
  const active = null as BatchKind | null
  return {
    batches: new Map(),
    made: new WeakMap<object, unknown>(),
    active,
    target: undefined,
  }
}

/** The batch of `kind`, after drawing the one in use if it's another kind. */
export function batchFor(view: Renderer, kind: BatchKind): unknown {
  if (view.active !== kind) drawActive(view)
  view.active = kind
  return view.batches.get(kind) ?? madeBatch(view, kind)
}

/** Draws what the batch in use holds, into the draw's target. */
export function drawActive(view: Renderer): void {
  if (view.active === null) return
  view.backend.flush(view.batches.get(view.active), { target: view.target })
}

function madeBatch(view: Renderer, kind: BatchKind): unknown {
  const { capacity, signal } = view
  const made = view.backend.batch(view.gpu, {
    capacity,
    signal,
    fragment: FRAGMENTS[kind],
  })
  view.batches.set(kind, made)
  return made
}

/**
 * Each kind's fragment shader, in the backend's language: a signed-distance
 * glyph is solid inside 0.5 and fades over one screen pixel (`fwidth`), so
 * it stays sharp at any scale. GLSL ES 3.00, after cable's header.
 */
const FRAGMENTS: Record<BatchKind, string | undefined> = {
  plain: undefined,
  sdf: `void main() {
  float d = sampleTexture(v_uv).r;
  float w = max(fwidth(d), 0.0001);
  color = v_tint * smoothstep(0.5 - w, 0.5 + w, d);
}
`,
}

function checkedResolution(resolution: number): number {
  if (Number.isFinite(resolution) && resolution > 0) return resolution
  throw new RangeError(
    `island: resolution is ${resolution}; it's a number above 0, such as devicePixelRatio`,
  )
}
