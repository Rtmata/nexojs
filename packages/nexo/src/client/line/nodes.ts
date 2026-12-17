/**
 * The shape every graphics module's nodes share, 2D or 3D. Modules import
 * these as types only (`import type`): none of line's code runs inside
 * them, and the compiler checks the shape instead of a copy kept by hand.
 * The one value here is `FILTER_POSITION`, shader text the filter
 * contract shares: cable and glass import it, and so can a filter of
 * your own; a string, no code.
 */

import type { Listeners } from './events'

/** What a module reads of a texture: its size, and its resolution. cable's textures have them. */
export interface TextureLike {
  /** In the texture's own pixels, as its frames are. */
  readonly width: number
  readonly height: number
  /**
   * How many of its pixels make one scene pixel: 0.5 for a sheet packed
   * at half size (an atlas's `resolution`), 2 for an SVG drawn at twice
   * its size. A node that takes its size from the texture (or a frame of
   * it) divides by it, so it is drawn at the full-size picture's size. 1
   * when left out.
   */
  readonly resolution?: number
}

/** A rectangle of a target, in its pixels, y down. */
export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * A colour, in every module that takes one, as Pixi's `ColorSource`:
 * `0xRRGGBB` (opaque), a CSS colour (`'tomato'`, `'#ff6347'`,
 * `'rgb(255 99 71 / 50%)'`), or red, green, blue and an optional alpha
 * from 0 to 1 (`[1, 0.39, 0.28, 0.5]`), not premultiplied: the modules
 * premultiply it themselves. Where a colour has an alpha of its own beside
 * it (a filter's, a particle's), the colour's alpha is left out, as Pixi's.
 *
 *   fill(g, 'tomato')
 *   fill(g, 0xff6347)
 *   fill(g, [1, 0.39, 0.28, 0.5])
 */
export type ColorSource =
  | number
  | string
  | readonly [number, number, number]
  | readonly [number, number, number, number]

/**
 * A rectangle of a texture: `[x, y, width, height]` in the texture's
 * pixels. A trimmed atlas frame (its see-through border cut off when
 * packed) adds where the rectangle sat in the picture before trimming
 * and that picture's size, so it is drawn in its place: an animation of
 * trimmed frames doesn't jitter. A turned frame adds `turn` after those
 * four (0, 0 and its whole size when nothing was trimmed): how its
 * picture lies in the rectangle, as Pixi's `Texture.rotate`, one of
 * groupD8's values from 0 to 15. 2 is a quarter turn clockwise, as
 * Pixi's (Pixi reads a TexturePacker frame marked `rotated` so), 4 a
 * half turn, 6 three quarters; 8 to 14 are the same mirrored, and the
 * odd ones turns of 45° that read a diamond of the rectangle. The
 * picture's size before trimming is given upright, and on a quarter
 * turn the rectangle's sides swap when it is drawn. Sprites, and their
 * animations, draw turned frames; particles refuse them.
 *
 *   sprite(sheet, { frame: [0, 0, 16, 32, 0, 0, 32, 16, 2] }) // 32 × 16, upright
 */
export type Frame =
  | readonly [x: number, y: number, width: number, height: number]
  | readonly [
      x: number,
      y: number,
      width: number,
      height: number,
      trimX: number,
      trimY: number,
      sourceWidth: number,
      sourceHeight: number,
    ]
  | readonly [
      x: number,
      y: number,
      width: number,
      height: number,
      trimX: number,
      trimY: number,
      sourceWidth: number,
      sourceHeight: number,
      turn: number,
    ]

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
  /**
   * Its own point that sits at x, y (Pixi's `pivot`): the whole node moves
   * so that point is there, and it turns and scales around it too. 0, 0
   * by default. 3D adds `pivotZ`.
   */
  pivotX: number
  pivotY: number
}

/**
 * How a node mixes with what's below, as Pixi names them: `inherit`
 * takes its group's (in 3D, the material's own); the `GpuBlendMode`s are
 * the GPU's own mixing, the `AdvancedBlendMode`s need the backdrop.
 */
export type BlendMode = 'inherit' | GpuBlendMode | AdvancedBlendMode

/**
 * A mix the GPU does by itself as each pixel lands, with Pixi's factors:
 * `normal` lays it over, `add` adds light, `multiply` darkens, `screen`
 * lightens, `erase` cuts its shape out, `none` replaces what is below,
 * `min` and `max` keep the smaller or larger of the two in each channel,
 * alpha included. The `-npm` ones are `normal`, `add` and `screen` for a
 * colour whose alpha isn't premultiplied (a texture uploaded without
 * premultiplying): they multiply it by its alpha as it lands.
 */
export type GpuBlendMode =
  | 'normal'
  | 'add'
  | 'multiply'
  | 'screen'
  | 'erase'
  | 'none'
  | 'min'
  | 'max'
  | 'normal-npm'
  | 'add-npm'
  | 'screen-npm'

/**
 * A mix that needs what is already drawn below it (the backdrop): Pixi's
 * 21 advanced modes and CSS's `hue`, by the formulas of W3C Compositing
 * and Blending Level 1 where it has them; the spec has no `divide`,
 * `hard-mix`, `linear-*`, `negation`, `pin-light`, `subtract` or
 * `vivid-light`, so those follow Pixi's, with its mistakes fixed
 * (`linear-light` dodges in its upper half; `vivid-light` never divides
 * by zero). The node is drawn alone as one picture and mixed with a
 * copy of the backdrop, made only for the nodes that need one.
 */
export type AdvancedBlendMode =
  | 'color'
  | 'color-burn'
  | 'color-dodge'
  | 'darken'
  | 'difference'
  | 'divide'
  | 'exclusion'
  | 'hard-light'
  | 'hard-mix'
  | 'hue'
  | 'lighten'
  | 'linear-burn'
  | 'linear-dodge'
  | 'linear-light'
  | 'luminosity'
  | 'negation'
  | 'overlay'
  | 'pin-light'
  | 'saturation'
  | 'soft-light'
  | 'subtract'
  | 'vivid-light'

/**
 * A mask, placed in the masked node's own space. A shape mask: `node`'s
 * shape hides what's outside it, or with `inverse` what's inside. With
 * `soft`, `node` is drawn as a picture and each pixel of the masked node
 * is kept as much as that picture's `channel` says there (0 hides, 1
 * keeps), or with `inverse` as much as 1 minus it: a sprite fades a node
 * out by its own transparency, a grey picture by how light it is.
 *
 *   card.mask = { node: vignette, soft: true }
 *
 * `channel` goes only with `soft: true`: a shape mask reads no picture.
 */
export type Mask<N = Common> =
  | {
      readonly node: N
      readonly inverse?: boolean
      readonly soft?: false
    }
  | {
      readonly node: N
      readonly inverse?: boolean
      readonly soft: true
      /**
       * What a soft mask reads of its picture: `alpha` (the default);
       * `luminance`, how light it is, as CSS's `mask-mode: luminance`
       * (0.2126 red + 0.7152 green + 0.0722 blue, of the picture
       * premultiplied, so a see-through part keeps less); or `red`, times
       * the alpha as Pixi's default mask reads it (a see-through red
       * picture keeps its alpha squared).
       */
      readonly channel?: 'alpha' | 'luminance' | 'red'
    }

/** A uniform's value in a filter: a number or a vector, by its GLSL name. */
export type FilterUniform = number | readonly number[]

/**
 * One draw of a filter over a texture: a fragment shader as Pixi writes
 * one (it reads `uTexture` at `vTextureCoord` and writes `finalColor`),
 * with its own uniforms and textures, and its own vertex shader when it
 * needs one (Pixi's blur reads its neighbours there).
 */
export interface FilterPass<T extends TextureLike = TextureLike> {
  readonly fragment: string
  readonly vertex?: string
  readonly uniforms?: Readonly<Record<string, FilterUniform>>
  readonly samplers?: Readonly<Record<string, T>>
  /**
   * Uniforms the renderer fills on each draw, by name: a 3 × 3 matrix,
   * column by column, from the filter's texture coordinates to the
   * sprite's own (0 to 1 over its texture), as Pixi's
   * `calculateSpriteMatrix`: a displacement map that moves with its sprite.
   */
  readonly spriteMatrices?: Readonly<Record<string, object>>
  /**
   * Uniforms the renderer fills on each draw, by name: how the sprite is
   * turned on the screen (its parents' turn and its own, sizes taken
   * out), a 2 × 2 matrix column by column as a vec4, as Pixi's
   * displacement `uRotation`: a map pushes the way it is turned.
   */
  readonly spriteRotations?: Readonly<Record<string, object>>
}

/**
 * Where a filter pass draws, as GLSL for the start of its vertex shader:
 * the inputs every pass gets (`aPosition`, 0 to 1 over the area, and
 * `uInputSize`, `uOutputFrame` and `uOutputTexture`, as Pixi's) and two
 * functions. `filterPosition()` is the area's corner in the target, at
 * `uOutputFrame.xy`, kept upright whether the target's rows run top
 * down (`uOutputTexture.z` 1) or bottom up (-1, the surface);
 * `filterTextureCoord()` is the corner in the input, from its top-left.
 * cable's default vertex is the one below; a filter's own vertex
 * (glass's blur, or one you write) starts the same way and adds what it
 * needs.
 *
 *   const vertex = `${FILTER_POSITION}
 *   out vec2 vTextureCoord;
 *   void main() {
 *     gl_Position = filterPosition();
 *     vTextureCoord = filterTextureCoord();
 *   }`
 */
export const FILTER_POSITION = `in vec2 aPosition;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
vec4 filterPosition() {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}
vec2 filterTextureCoord() {
  return aPosition * (uOutputFrame.zw * uInputSize.zw);
}`

/** What a filter draws now: its passes in order, the room it spreads into, and uniforms for every pass. */
export interface FilterPlan<T extends TextureLike = TextureLike> {
  readonly passes: readonly FilterPass<T>[]
  /** In scene pixels. */
  readonly padding: number
  readonly uniforms?: Readonly<Record<string, FilterUniform>>
  /**
   * Passes whose picture is laid over the drawn node and whatever is
   * below it with the GPU's `screen` blend, so it only lightens: bloom's
   * halo. They read what this filter receives, wherever it is in the
   * node's list, and the filters after it don't change them. The plan's
   * `uniforms` reach them too; a renderer fills no `spriteMatrices` in
   * them.
   */
  readonly screened?: readonly FilterPass<T>[]
}

/**
 * An effect drawn over a node: plain fields you change whenever you like
 * (`soft.strength = 12`, as in Pixi), and `make`, the function that turns
 * them into passes, called on every draw. Nothing is recomputed behind
 * your back: the renderer calls `make` where you can see it.
 */
export interface Filter<T extends TextureLike = TextureLike> {
  /** Called with the filter itself: each filter's own fields, typed. */
  make(filter: this): FilterPlan<T>
  /** Uniforms given to every pass: change them whenever you like (`fade.uniforms.uAlpha = 0.5`). */
  readonly uniforms: Record<string, FilterUniform>
  /** Real pixels per scene pixel for the filter's work: lower is cheaper and softer; `inherit` takes the renderer's. */
  resolution: number | 'inherit'
  enabled: boolean
  /** How the filtered node mixes with what's below: `inherit` takes the node's. */
  blendMode: BlendMode
  /**
   * Smooths the edges drawn into the filter's texture, multisampled as
   * the surface's own `antialias`. `inherit` (the default) follows the
   * surface, so pixel art on a sharp one stays sharp. As in Pixi, a
   * node's picture is antialiased unless one of its enabled filters
   * says `false` (or `inherit`s a sharp surface).
   */
  antialias: boolean | 'inherit'
  /** Only the part on the screen (or framebuffer) is filtered. */
  clipToViewport: boolean
  /**
   * Room around the node for what the filter spreads, in scene pixels,
   * as Pixi's `padding`: 0 by default. A filter whose own work needs more
   * (a blur's reach) gets the larger of the two, so this only adds room:
   * `ripple.padding = 10` lets a displacement's waves spill past the node.
   */
  padding: number
  /** The shader also gets what is already drawn below the node, as `uBackTexture`. */
  backdrop: boolean
}

/**
 * How a node takes part in pointer events, as Pixi's `eventMode`:
 * `none` ignores them, for it and everything in it; `passive` (the
 * default) gets none itself, and its children still can; `auto` gets
 * none itself and is hit-tested only when a parent is `static` or
 * `dynamic`; `static` gets them; `dynamic` gets them too, and also gets
 * moves while the pointer stands still and the scene moves under it.
 */
export type EventMode = 'none' | 'passive' | 'auto' | 'static' | 'dynamic'

/**
 * A shape in the node's own space that is hit instead of the node's own,
 * as Pixi's `hitArea`: anything with `contains(x, y)`. A point outside
 * it reaches neither the node nor anything in it.
 *
 *   button.hitArea = { contains: (x, y) => Math.hypot(x, y) <= 40 }
 */
export interface HitArea {
  contains(x: number, y: number): boolean
}

/** What every node has, in every module: its place, how see-through, whether drawn, its order and how it mixes. */
export interface Common extends Placement {
  /** A name of your own for it, as Pixi's `label`: in logs, or to find it by a walk of your own. `null` by default; nothing reads it. */
  label: string | null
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
  /** How it takes part in pointer events: `passive` by default (see `EventMode`). */
  eventMode: EventMode
  /** The CSS cursor over the canvas while the pointer is on it (a mouse or a pen): `null`, the canvas's own. */
  cursor: string | null
  /** What is hit instead of its own shape: `null`, its own shape. */
  hitArea: HitArea | null
  /** Whether what's in it can be hit: `true` by default. */
  interactiveChildren: boolean
  /**
   * Whether a draw may skip it, and everything in it, when what it covers
   * is wholly outside what is drawn into: `false` by default, so nothing
   * is measured that needn't be. Worth it for many nodes of which few are
   * in sight (a level's tiles).
   */
  cullable: boolean
  /** Whether what's in it may be skipped, each by its own `cullable`: `true` by default; `false` draws it all without testing. */
  cullableChildren: boolean
  /**
   * Its event handlers, in sight, by type: `{ pointertap: [ƒ] }`, and
   * `pointertapcapture` for the capture phase. `on` adds one until a
   * signal aborts; you may also write them yourself.
   */
  listeners: Listeners
}

/** A node that holds others: what `add` and `remove` need. */
export interface Parent<N = unknown> {
  readonly children: N[]
}
