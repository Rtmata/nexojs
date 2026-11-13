/**
 * What island needs from a GPU library, as a value: four functions.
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
  batch(gpu: Gpu, options: { capacity: number; signal?: AbortSignal }): Batch
  addQuad(batch: Batch, texture: Picture, quad: Quad): void
  /** Loose triangles in the same batch, so shapes and sprites keep their order; `null` draws in the tint alone. */
  addTriangles(
    batch: Batch,
    texture: Picture | null,
    triangles: TriangleSet,
  ): void
  /** `target`: wherever the backend can draw instead of the surface (cable's framebuffer). */
  flush(batch: Batch, options?: { target?: unknown }): void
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
