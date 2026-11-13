/**
 * The shape every graphics module's nodes share, 2D or 3D. Modules import
 * these as types only (`import type`): none of line's code runs inside
 * them, and the compiler checks the shape instead of a copy kept by hand.
 */

/** What a module reads of a texture: its size. cable's textures have it. */
export interface TextureLike {
  readonly width: number
  readonly height: number
}

/** A rectangle of a texture: `[x, y, width, height]` in the texture's pixels. */
export type Frame = readonly [number, number, number, number]

/**
 * Where a node is, as flat fields. `rotation` turns about Z: on a screen
 * that is the only turn there is, so 2D and 3D mean the same by it.
 */
export interface Placement {
  x: number
  y: number
  /** In radians: `radians(45)` from degrees. */
  rotation: number
  scaleX: number
  scaleY: number
  /**
   * The point it turns and scales around, in its own units, without
   * moving it (Pixi's `origin`): 0, 0 by default. 3D adds `originZ`.
   */
  originX: number
  originY: number
}

/**
 * How a node mixes with what's below, as Pixi names them: `normal` lays
 * it over, `add` adds light, `multiply` darkens, `screen` lightens,
 * `erase` cuts its shape out; `inherit` takes its group's (in 3D, the
 * material's own).
 */
export type BlendMode =
  'inherit' | 'normal' | 'add' | 'multiply' | 'screen' | 'erase'

/**
 * A shape mask: `node`'s shape hides what's outside it, or with `inverse`
 * what's inside. It is placed in the masked node's own space.
 */
export interface Mask<N = Common> {
  readonly node: N
  readonly inverse?: boolean
}

/** A uniform's value in a filter: a number or a vector, by its GLSL name. */
export type FilterUniform = number | readonly number[]

/**
 * One draw of a filter over a texture: a fragment shader as Pixi writes
 * one (it reads `uTexture` at `vTextureCoord` and writes `finalColor`;
 * `uInputSize` is `[width, height, 1 / width, 1 / height]`), with its own
 * uniforms and textures.
 */
export interface FilterPass<T extends TextureLike = TextureLike> {
  readonly fragment: string
  readonly uniforms?: Record<string, FilterUniform>
  readonly samplers?: Readonly<Record<string, T>>
}

/**
 * An effect drawn over a node: its passes, one after another, each
 * reading what the last one drew. `uniforms` are given to every pass:
 * change them whenever you like (`fade.uniforms.uAlpha = 0.5`).
 */
export interface Filter<T extends TextureLike = TextureLike> {
  readonly passes: readonly FilterPass<T>[]
  readonly uniforms: Record<string, FilterUniform>
  /** Room around the node for what the filter spreads (a blur, a glow), in scene pixels. */
  padding: number
  /** Real pixels per scene pixel for the filter's work: lower is cheaper and softer; `inherit` takes the renderer's. */
  resolution: number | 'inherit'
  enabled: boolean
  /** How the filtered node mixes with what's below: `inherit` takes the node's. */
  blendMode: BlendMode
  /** Smooths the edges drawn into the filter's texture. */
  antialias: boolean
  /** Only the part on the screen (or framebuffer) is filtered. */
  clipToViewport: boolean
  /** The shader also gets what is already drawn below the node, as `uBackTexture`. */
  backdrop: boolean
}

/** What every node has, in every module: its place, how see-through, whether drawn, its order and how it mixes. */
export interface Common extends Placement {
  /** 0 to 1, multiplied down the tree. */
  alpha: number
  visible: boolean
  /** Higher draws over lower among siblings; equal ones keep the order they were added in. */
  zIndex: number
  /** How it mixes with what's below: `inherit` (the default) takes its group's. */
  blendMode: BlendMode
  /** A shape that shows only what's inside it (or, `inverse`, outside it): none by default. */
  mask: Mask | null
  /** Effects drawn over the node and everything in it, in order: none by default. */
  filters: Filter[]
  /**
   * The rectangle filters work on, `[x, y, width, height]` in the node's
   * own space: measured from what it draws, plus `padding`, when `null`.
   */
  filterArea: readonly [number, number, number, number] | null
}

/** A node that holds others: what `add` and `remove` need. */
export interface Parent<N = unknown> {
  readonly children: N[]
}
