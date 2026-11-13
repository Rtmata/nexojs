/**
 * What island needs from a GPU library, as a value: six functions.
 * cable meets it as it is (`import * as cable from '@nexoamigos/nexo/cable'`);
 * island imports none, so the scene knows no WebGL, and another backend
 * with this shape (WebGPU, one day) needs no change here. cable's own
 * types are not imported either: these say only what island uses.
 */
export interface QuadBackend<
  Gpu = never,
  Batch = unknown,
  Picture extends TextureLike = TextureLike,
> {
  /** `fragment`: the batch's own fragment shader, in the backend's language (cable: GLSL ES 3.00 after its header). */
  batch(
    gpu: Gpu,
    options: { capacity: number; signal?: AbortSignal; fragment?: string },
  ): Batch
  addQuad(batch: Batch, texture: Picture, quad: Quad): void
  /** Loose triangles in the same batch, so shapes and sprites keep their order; `null` draws in the tint alone. */
  addTriangles(
    batch: Batch,
    texture: Picture | null,
    triangles: TriangleSet,
  ): void
  /**
   * `target`: wherever the backend can draw instead of the surface (cable's
   * framebuffer); `blend`: how it mixes; `stencil`: its part in a mask.
   */
  flush(batch: Batch, options?: Flush): void
  /** A texture from pixels the browser drew (text, a font atlas). */
  texture(
    gpu: Gpu,
    source: TexImageSource,
    options?: { filter?: 'nearest' | 'linear'; signal?: AbortSignal },
  ): Picture
  /** New pixels of the same size for a texture made by `texture`. */
  upload(gpu: Gpu, texture: Picture, source: TexImageSource): void
  /** The batch fragment for signed-distance glyphs, in the backend's language: island holds none. */
  readonly SDF_FRAGMENT: string
}

/** How a flush draws, as island asks it: where, mixed how, and its part in a mask. */
export interface Flush {
  readonly target?: unknown
  readonly blend?: 'normal' | 'add' | 'multiply' | 'screen' | 'erase'
  readonly stencil?: StencilStep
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

/** What island reads of a texture: its size. cable's textures have it. */
export interface TextureLike {
  readonly width: number
  readonly height: number
}

/** One quad as the backend draws it: corners in surface pixels (y down), and a premultiplied tint. */
export interface Quad {
  readonly corners: readonly number[]
  /** `[u0, v0, u1, v1]` from 0 to 1: which part of the texture (all of it by default). */
  readonly uv?: readonly number[]
  readonly tint?: readonly [number, number, number, number]
}

/** Triangles as the backend draws them: every three points one, in surface pixels (y down). */
export interface TriangleSet {
  readonly positions: readonly number[]
  readonly uvs?: readonly number[]
  readonly tint?: readonly [number, number, number, number]
}
