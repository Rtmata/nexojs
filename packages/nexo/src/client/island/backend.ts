import type { Primitive, UniformValue } from './shader-mesh'
import type {
  AdvancedBlendMode,
  FilterPlan,
  GpuBlendMode,
  Rect,
  TextureLike,
} from '../line/nodes'
import type { ParticleColumns } from './particles'

export type { TextureLike }

declare const kind: unique symbol
/** A backend's own value that island only hands back to it: each kind its own type, so one can't be passed where another goes. */
export type Handle<Kind extends string> = { readonly [kind]: Kind }

/** Any backend, as `renderer` takes it: its own values are its business. */
export type AnyBackend<Gpu = any> = QuadBackend<
  Gpu,
  any,
  any,
  any,
  any,
  any,
  any
>

/**
 * A batch as island holds it: a handle, and how its flushes draw
 * (`draw`). island sets `draw` each time a run of leaves under one
 * target, blend, mask and grid starts (`batchFor`).
 */
export type HeldBatch = Handle<'batch'> & { draw: Flush }

/** A backend as island holds it: batches, recordings, pools and particle buffers each a handle of its own kind. */
export type HeldBackend = QuadBackend<
  any,
  HeldBatch,
  any,
  any,
  Handle<'recording'>,
  Handle<'pool'>,
  Handle<'particles'>
>

/**
 * What island needs from a GPU library, as a value.
 * cable meets it as it is (`import * as cable from '@nexoamigos/nexo/cable'`);
 * island imports none, so the scene knows no WebGL, and another backend
 * with this shape (WebGPU, one day) needs no change here. cable's own
 * types are not imported either: these say only what island uses.
 */
export interface QuadBackend<
  Gpu = never,
  /** island sets its `draw` when a run starts, and `flush` reads it. */
  Batch extends { draw: Flush } = { draw: Flush },
  Picture extends TextureLike = TextureLike,
  Target extends { readonly texture: Picture } = { readonly texture: Picture },
  /** What `recording`, `recordSmooth` and `smoothRecording` give, and `seal`, `rerecord` and `replay` take. */
  Recording = unknown,
  /** What `pool` gives, and `borrow`, `giveBack` and a pass's `pool` take. */
  Pool = unknown,
  /** What `particleBuffers` gives and `drawParticles` takes. */
  Particles = unknown,
> {
  /** `fragment`: the batch's own fragment shader, in the backend's language (cable: GLSL ES 3.00 after its header). */
  batch(
    gpu: Gpu,
    options: { capacity: number; signal?: AbortSignal; fragment?: string },
  ): Batch
  /** Into a batch, or a recording being filled (it is one: a recording has a batch's fields). */
  addQuad(batch: Batch | Recording, texture: Picture, quad: Quad): void
  /** Loose triangles in the same batch, so shapes and sprites keep their order; `null` draws in the tint alone. */
  addTriangles(
    batch: Batch | Recording,
    texture: Picture | null,
    triangles: TriangleSet,
  ): void
  /**
   * Draws what the batch holds as its `draw` says (`Flush`: where, mixed
   * and masked how, snapped to what grid), and empties it; the draw a
   * full batch makes by itself reads the same `draw`.
   */
  flush(batch: Batch): void
  /**
   * Room to record triangles once and keep them on the GPU: filled with
   * `addTriangles` as a batch is, then `seal`ed, then drawn with `replay`
   * as often as asked. Freed with `signal`; after the GPU's context
   * comes back (`contextRestoresOf` counts it) it is recorded again.
   */
  recording(gpu: Gpu, options: { signal?: AbortSignal }): Recording
  /** Copies a recording to the GPU, over its buffers when it fits in them. */
  seal(recording: Recording): void
  /**
   * Empties a sealed recording to record other triangles into it, its GL
   * objects kept: what a kept graphics node that changed is recorded into.
   */
  rerecord(recording: Recording): void
  /**
   * Smooth shapes recorded on the GPU, sealed: each point a joint placed
   * where it lands, its edges' coverage worked out there (Pixi's
   * SmoothGraphics). Drawn with `replay`; freed with `signal`; after the
   * context comes back it is recorded again.
   */
  recordSmooth(
    gpu: Gpu,
    shapes: readonly SmoothShape<Picture>[],
    options: { signal?: AbortSignal; dashes?: boolean },
  ): Recording
  /**
   * Room for many small smooth shapes moved on the CPU and drawn in one
   * call (`flush`), as `batch` is for quads; only `addSmooth` writes it.
   */
  smoothBatch(
    gpu: Gpu,
    options: { capacity: number; signal?: AbortSignal; dashes?: boolean },
  ): Batch
  /** An empty recording of smooth shapes, filled with `addSmooth`, then `seal`ed and drawn with `replay`: a render group's smooth leaves. */
  smoothRecording(
    gpu: Gpu,
    options: { signal?: AbortSignal; dashes?: boolean },
  ): Recording
  /**
   * Smooth shapes into a smooth batch or recording, moved by `matrix`
   * (points, widths, where their paint is read) and tinted by `tint`
   * (premultiplied) on the way in.
   */
  addSmooth(
    target: Batch | Recording,
    shapes: readonly SmoothShape<Picture>[],
    place: {
      matrix?: readonly [number, number, number, number, number, number]
      tint?: readonly [number, number, number, number]
      dash?: StrokeDash
    },
  ): void
  /** Draws a sealed recording as a flush would, its points moved by `matrix` and its tints multiplied by `tint` (premultiplied). */
  replay(gpu: Gpu, recording: Recording, options?: Replay): void
  /**
   * One draw call with a program of the node's own (a `shaderMesh` node), as
   * cable's `render`: its inputs as given, the scene's values (matrices,
   * tint) set where the program reads them.
   */
  render(gpu: Gpu, draw: ShaderMeshDraw<Picture>): void
  /** The matrix from `target`'s pixels, y down, to clip space, its rows as it keeps them: Pixi's `uProjectionMatrix`. */
  projectionOf(gpu: Gpu, target?: Target): number[]
  /** A texture from pixels the browser drew (text, a font atlas, a gradient); `wrap`: how it is read past its edges. */
  texture(
    gpu: Gpu,
    source: TexImageSource,
    options?: {
      scaleMode?: 'nearest' | 'linear'
      wrap?: Wrap
      signal?: AbortSignal
    },
  ): Picture
  /** New pixels of the same size for a texture made by `texture`. */
  upload(gpu: Gpu, texture: Picture, source: TexImageSource): void
  /** The batch fragment for signed-distance glyphs, in the backend's language: island holds none. */
  readonly SDF_FRAGMENT: string
  /** Room to draw a filtered node into: a pool of targets, lent and given back (island only hands it back: its shape is the backend's). */
  pool(gpu: Gpu, options: { signal: AbortSignal }): Pool
  /** A target at least `size`, its top row first, as passes read and draw. `antialias`: draws into it are smoothed, and `resolveSamples` must turn them into its texture before it is read. */
  borrow(
    pool: Pool,
    size: { width: number; height: number },
    options?: { antialias?: boolean },
  ): Target
  giveBack(pool: Pool, target: Target): void
  /**
   * A target of its own, exactly `size`, freed with `signal`: what
   * `generateTexture` and `cacheAsTexture` draw into. `topRowFirst`
   * stores its top row first, as an image, so its texture is upright as
   * a sprite; `scaleMode` is how its texture is read; `resolution`, how
   * many of its texture's pixels make one scene pixel (1 by default);
   * `wrap`, `wrapS` and `wrapT`, how it is read past its edges, as a
   * `texture`'s (`clamp` by default).
   */
  framebuffer(
    gpu: Gpu,
    size: { width: number; height: number },
    options: {
      antialias?: boolean
      scaleMode?: 'nearest' | 'linear' | 'sharp'
      topRowFirst?: boolean
      resolution?: number
      wrap?: Wrap
      wrapS?: Wrap
      wrapT?: Wrap
      signal?: AbortSignal
    },
  ): Target
  /**
   * How many times the GPU's context came back after a loss. What was
   * drawn into a target is gone after each: a cached texture drawn at
   * another count is drawn again.
   */
  contextRestoresOf(gpu: Gpu): number
  /** Whether `target`, or the surface, is antialiased: what filters that `inherit` follow. */
  targetAntialias(gpu: Gpu, target?: Target): boolean
  /** Smooths what was drawn into an antialiased target into its texture. */
  resolveSamples(gpu: Gpu, target: Target): void
  /** Fills a target (or the surface) with one colour, not premultiplied (the backend premultiplies it), its masks emptied. */
  clear(
    gpu: Gpu,
    color: readonly [number, number, number, number],
    options?: { target?: Target },
  ): void
  /** The size of `target`, or of the surface, in real pixels. */
  targetSize(gpu: Gpu, target?: Target): { width: number; height: number }
  /**
   * Every pass of every filter's plan from `input`, the last straight
   * into `target` (the surface when left out) at `at` (its corner when
   * left out), mixed by `blend` and masked by `stencil`; `resolution`:
   * real pixels of `input` per scene pixel, so the passes measure their
   * distances in scene pixels, and `targetResolution` (`resolution` when
   * left out), of `target`.
   */
  applyFilters(
    gpu: Gpu,
    plans: readonly FilterPlan<Picture>[],
    options: {
      input: Target
      target?: Target
      at?: readonly [number, number]
      targetResolution?: number
      blend?: GpuBlendMode
      stencil?: StencilStep
      pool: Pool
      area: { width: number; height: number }
      resolution: number
      /** Where the area sits in the draw's whole target, and its size, in real pixels: cable's `globalFrame`, the passes' `uGlobalFrame`. */
      globalFrame: readonly [number, number, number, number]
    },
  ): void
  /** Compiles now what `applyFilters` compiles on its first draw of `plans` (each pass's shader), drawing nothing: what `prepare` makes ahead. */
  prepareFilters(gpu: Gpu, plans: readonly FilterPlan<Picture>[]): void
  /**
   * Draws `area` of `input` (from its top-left corner, as a lent
   * target holds it) into `rect` of `target` (y down), any size, read as
   * `filterMode` says: the last step of a pixel-perfect scene drawn apart.
   */
  upscale(
    gpu: Gpu,
    options: {
      input: Picture
      area: { width: number; height: number }
      target?: Target
      rect: { x: number; y: number; width: number; height: number }
      filterMode: 'retroAA' | 'point'
    },
  ): void
  /**
   * Copies `rect` (y down) of `source`, or of the surface, to the
   * top-left corner of `destination` (a lent target's), the same size: what is drawn
   * below a node that mixes with it.
   */
  copyToTexture(
    gpu: Gpu,
    options: { source?: Target; rect: Rect; destination: Picture },
  ): void
  /**
   * Each advanced blend mode as a filter pass's fragment, in the
   * backend's language: it reads the node's picture as `uTexture` and the
   * backdrop as `uBackTexture`, and writes the two mixed.
   */
  readonly BLEND_FRAGMENTS: Readonly<Record<AdvancedBlendMode, string>>
  /**
   * A soft mask as a filter pass's fragment, in the backend's language:
   * it reads the node's picture as `uTexture` and the mask's as
   * `uMaskTexture`, and keeps the first as much as the second's channel
   * says (`uChannel` 1: alpha, 2: luminance, 0: red times alpha; `uInverse` 1: 1
   * minus it).
   */
  readonly MASK_FRAGMENT: string
  /**
   * A tiling of a frame of `texture`, in a draw call of its own with the
   * backend's own shader (cable's `renderTiling`): the GPU's repeat can
   * only repeat a whole texture. Each pixel finds its place in its tile,
   * maps it into the frame and reads half a texel inside it.
   */
  renderTiling(gpu: Gpu, texture: Picture, tiling: TilingDraw): void
  /** Compiles now the shader `renderTiling` compiles on its first draw, drawing nothing: what `prepare` makes ahead. */
  prepareTiling(gpu: Gpu): void
  /** A particle container's own room on the GPU (Pixi's `ParticleBuffer`), for `capacity` particles, freed with `signal`. */
  particleBuffers(
    gpu: Gpu,
    options: { capacity: number; signal?: AbortSignal },
  ): Particles
  /** Particles drawn from their columns in one call, in order, their corners worked out on the GPU. */
  drawParticles(
    buffers: Particles,
    texture: Picture,
    particles: ParticleDraw,
  ): void
}

/**
 * Particles as island hands them to the backend: their columns (`tint`
 * and `frame` whole numbers, the rest floats), which of them to copy to
 * the GPU now, the frames (`[x, y, width, height]` in texture pixels,
 * copied with `frame`), the matrix to target pixels and a premultiplied
 * tint over all of them; drawn as a flush says.
 */
export interface ParticleDraw extends Flush {
  readonly columns: ParticleColumns
  readonly count: number
  readonly upload: readonly (keyof ParticleColumns)[]
  readonly frames: readonly (readonly [number, number, number, number])[]
  readonly matrix: readonly [number, number, number, number, number, number]
  readonly tint?: readonly [number, number, number, number]
}

/**
 * A tiling of a frame as island hands it to the backend: its corners in
 * target pixels (y down, top-left first, clockwise), where each falls in
 * the pattern in tiles, `map` (`[a, b, c, d, tx, ty]`) from a point of
 * one tile (0 to 1, the picture upright and before trimming) to the
 * texture (0 to 1), the part of a tile the frame holds (`trim`, 0 to 1;
 * outside it nothing is drawn) and the frame's rectangle in the texture
 * (`frame`, 0 to 1), a premultiplied tint; drawn as a flush says, its
 * corners already snapped.
 */
export interface TilingDraw extends Omit<Flush, 'pixelGrid'> {
  readonly corners: FourPoints
  readonly tiles: FourPoints
  readonly map: readonly [number, number, number, number, number, number]
  readonly trim: readonly [number, number, number, number]
  readonly frame: readonly [number, number, number, number]
  readonly tint?: readonly [number, number, number, number]
}

/**
 * How a flush draws, as island asks it (a batch's `draw`): where, mixed
 * how (`none` replaces what is there: a picture already mixed with its
 * backdrop), and its part in a mask.
 */
export interface Flush {
  readonly target?: unknown
  readonly blend?: GpuBlendMode
  readonly stencil?: StencilStep
  /** A grid every vertex snaps to, in target pixels (y down): for `roundPixels` and pixel snapping. */
  readonly pixelGrid?: PixelGrid
}

/** A `shaderMesh` node's draw call, as cable's `render` takes it. */
export interface ShaderMeshDraw<Picture = TextureLike> extends Omit<
  Flush,
  'target' | 'pixelGrid'
> {
  readonly target?: any
  readonly program: any
  readonly attributes: Readonly<
    Record<
      string,
      {
        readonly buffer: any
        readonly size: 1 | 2 | 3 | 4
        readonly instance?: boolean
      }
    >
  >
  readonly uniforms: Readonly<Record<string, UniformValue>>
  readonly optionalUniforms: Readonly<Record<string, UniformValue>>
  readonly samplers: Readonly<Record<string, Picture>>
  readonly vertices: number
  readonly primitive: Primitive
  readonly indices?: any
  readonly instances: number
}

/** How a recording is drawn: as a flush, under the node's matrix to target pixels and its tint. */
export interface Replay extends Flush {
  /** `[a, b, c, d, tx, ty]`, as island's matrices. */
  readonly matrix?: readonly [number, number, number, number, number, number]
  readonly tint?: readonly [number, number, number, number]
  /** A smooth recording's strokes drawn with these dashes over their own. */
  readonly dash?: StrokeDash
}

/**
 * Dashes given to every stroke of smooth shapes at the draw: in the
 * shapes' own pixels; a pixel line's in CSS pixels, `resolution`
 * target pixels each.
 */
export interface StrokeDash {
  readonly dash: number
  readonly gap: number
  readonly resolution: number
}

/** A grid's cell side and one of its corners, in target pixels. */
export interface PixelGrid {
  readonly size: number
  readonly origin: readonly [number, number]
}

/**
 * A draw's part in a stencil mask: `increment` turns level `level` into
 * `level + 1` where drawn, `decrement` the reverse (both drawing no
 * colour), `test` draws only where the level is `level`.
 */
export interface StencilStep {
  readonly mode: 'increment' | 'decrement' | 'test'
  readonly level: number
}

/** Four points, `[x0, y0, … x3, y3]`. */
export type FourPoints = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]

/** One quad as the backend draws it: corners in surface pixels (y down), and a premultiplied tint. */
export interface Quad {
  readonly corners: FourPoints
  /** Where each corner reads the texture, `[u, v]` from 0 to 1 in the corners' order: all of it, upright, by default. */
  readonly uv?: FourPoints
  readonly tint?: readonly [number, number, number, number]
}

/**
 * One run of a smooth fill or stroke as island hands it over: nine
 * numbers a vertex (previous point, the segment's two, next point or a
 * fill edge's bisector, in the node's own pixels, and Pixi's `16 × joint
 * + vertex number`), how far along its run each vertex's segment
 * starts, and the triangles over them; the stroke's width (in
 * its pixels, or in target pixels for a `pixelLine`; 0 for a fill), its
 * miter limit, its premultiplied colour, and its paint: a texture read
 * at `uv` (`[a, b, c, d, tx, ty]` from the node's pixels), as a
 * gradient when `gradient` says; and its dashes.
 */
export interface SmoothShape<Picture = TextureLike> {
  readonly vertices: readonly number[]
  /** One number a vertex: how far along its run its segment starts, in the node's pixels. */
  readonly travel: readonly number[]
  readonly indices: readonly number[]
  /** Dashes `dash` long, `gap` apart along the run (in its pixels, or target pixels for a `pixelLine`); `null`: solid. */
  readonly dash: { readonly dash: number; readonly gap: number } | null
  readonly width: number
  readonly pixelLine: boolean
  readonly miterLimit: number
  readonly tint: readonly [number, number, number, number]
  readonly texture: Picture | null
  readonly uv: readonly [number, number, number, number, number, number]
  readonly gradient?: TriangleSet['gradient']
}

/** Triangles as the backend draws them: every three points one, in surface pixels (y down). */
export interface TriangleSet {
  readonly positions: readonly number[]
  readonly uvs?: readonly number[]
  readonly tint?: readonly [number, number, number, number]
  /**
   * The texture is a gradient's strip, offset 0 to 1 from left to right,
   * and each pixel works out where along it it is from its uv, as Canvas
   * 2D does: `linear`, u is how far along; `radial`, (u, v) is a point
   * where the start circle is centred on (0, 0) with radius `r0` and the
   * end one on (1, 0) with radius `r0 + dr` (`concentric`: both on (0,
   * 0)), and it takes the largest circle between and beyond them through
   * it, or paints nothing where none passes (outside a cone). `spread`:
   * what lies past the ends.
   */
  readonly gradient?:
    | { readonly kind: 'linear'; readonly spread: Spread }
    | {
        readonly kind: 'radial' | 'concentric'
        readonly spread: Spread
        readonly r0: number
        readonly dr: number
      }
}

/** What a gradient does past its ends: keeps their colours, starts again, or goes back. */
type Spread = 'clamp' | 'repeat' | 'mirror'

/** How a texture is read past its edges: its edge pixels stretched, repeated, or repeated mirrored (cable's `Wrap`). */
export type Wrap = 'clamp' | 'repeat' | 'mirror'
