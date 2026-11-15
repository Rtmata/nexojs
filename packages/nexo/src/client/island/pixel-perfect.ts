/**
 * Unity's Pixel Perfect Camera (URP's `PixelPerfectCamera`), as a
 * renderer option: the scene is written in reference pixels and drawn at
 * the largest whole zoom that fits the target, the reference area
 * centred. Its settings keep Unity's names, in camelCase.
 *
 *   renderer(gpu, { signal, backend: cable, pixelPerfect: { referenceResolution: [320, 180], cropFrame: 'windowbox' } })
 */
export interface PixelPerfect {
  /** The size the scene is made for, in its own pixels (Unity's Reference Resolution). */
  readonly referenceResolution: readonly [number, number]
  /**
   * What of the target shows the scene (Unity's Crop Frame): `none` (the
   * default) lets it show past the reference area; `pillarbox`,
   * `letterbox` and `windowbox` show only the reference area's width,
   * height or both at the zoom; `stretchFill` stretches the windowboxed
   * area to fill the target, its aspect kept. What is cut away is what
   * the target was cleared with: clear it black for Unity's black bars.
   */
  readonly cropFrame?: CropFrame
  /**
   * Unity's Grid Snapping: `none` (the default); `pixelSnapping` moves
   * every vertex to a whole reference pixel; `upscaleRenderTexture` draws
   * the scene at reference pixels, as close as possible to the reference
   * resolution with the target's whole aspect, then scales it up.
   */
  readonly gridSnapping?: GridSnapping
  /**
   * How a picture scaled up is read (`upscaleRenderTexture`,
   * `stretchFill`), Unity's Filter Mode: `retroAA` (the default) is point
   * sampling to the closest whole multiple, then bilinear for the rest;
   * `point` is nearest.
   */
  readonly filterMode?: 'retroAA' | 'point'
}

export type CropFrame =
  'none' | 'pillarbox' | 'letterbox' | 'windowbox' | 'stretchFill'

export type GridSnapping = 'none' | 'pixelSnapping' | 'upscaleRenderTexture'

interface Size {
  readonly width: number
  readonly height: number
}

/** Where a scene goes in one draw. */
export interface Framing {
  /** Pixels of what the scene is drawn into per scene pixel. */
  readonly scale: number
  /** Where the scene's (0, 0) lands in what it is drawn into, y down. */
  readonly origin: readonly [number, number]
  /**
   * Drawn first into a lent target `size` big, then upscaled into `rect`
   * of the real target (y down); `null`: straight into the target.
   */
  readonly apart: {
    readonly size: Size
    readonly rect: Size & { readonly x: number; readonly y: number }
    readonly filterMode: 'retroAA' | 'point'
  } | null
}

/**
 * Where a pixel-perfect scene goes on a target `target` big, as Unity's
 * `PixelPerfectCameraInternal` works it out. The zoom is the largest
 * whole number of target pixels per reference pixel that fits, at least
 * 1: a 10 × 10 reference on a 35 × 25 target is zoomed 2, its area at
 * (7, 2). With no crop, at zoom 1 `upscaleRenderTexture` is drawn
 * straight too, as Unity's: there is nothing to scale up.
 *
 *   framingOf({ referenceResolution: [10, 10] }, { width: 35, height: 25 }) // { scale: 2, origin: [7, 2], apart: null }
 */
export function framingOf(settings: PixelPerfect, target: Size): Framing {
  const [w, h] = settings.referenceResolution
  const zoom = Math.max(
    1,
    Math.floor(Math.min(target.width / w, target.height / h)),
  )
  const crop = settings.cropFrame ?? 'none'
  const upscaled = settings.gridSnapping === 'upscaleRenderTexture'
  if (crop === 'none' && (!upscaled || zoom === 1))
    return {
      scale: zoom,
      origin: centred([w * zoom, h * zoom], target),
      apart: null,
    } // Unity's plain camera: straight in, at the zoom; upscaled at zoom 1 too, nothing to scale up
  // Drawn apart: at reference pixels (upscaleRenderTexture), or at the zoom only to be cut (a crop)
  const scale = upscaled ? 1 : zoom
  const cropX =
    crop === 'pillarbox' || crop === 'windowbox' || crop === 'stretchFill'
  const cropY =
    crop === 'letterbox' || crop === 'windowbox' || crop === 'stretchFill'
  const uncut = (side: number) =>
    upscaled ? Math.floor(side / zoom / 2) * 2 : side // Unity keeps it even, so it centres on whole pixels
  const size = {
    width: cropX ? w * scale : uncut(target.width),
    height: cropY ? h * scale : uncut(target.height),
  }
  const origin = centred([w * scale, h * scale], size)
  const filterMode = settings.filterMode ?? 'retroAA'
  const rect =
    crop === 'stretchFill'
      ? stretched(size, target)
      : placed(size, upscaled ? zoom : 1, target)
  return { scale, origin, apart: { size, rect, filterMode } }
}

/** The corner that centres `[width, height]` in `outer`, on whole pixels. */
function centred([width, height]: [number, number], outer: Size) {
  return [
    Math.floor((outer.width - width) / 2),
    Math.floor((outer.height - height) / 2),
  ] as [number, number]
}

/** `size` scaled by the whole `factor`, centred in `target`. */
function placed(size: Size, factor: number, target: Size) {
  const [width, height] = [size.width * factor, size.height * factor]
  const [x, y] = centred([width, height], target)
  return { x, y, width, height }
}

/** `size` scaled to fill `target` with its aspect kept (Unity's stretch fill), in whole pixels, centred. */
function stretched(size: Size, target: Size) {
  const fill = Math.min(target.width / size.width, target.height / size.height)
  const width = Math.round(size.width * fill)
  const height = Math.round(size.height * fill)
  const [x, y] = centred([width, height], target)
  return { x, y, width, height }
}
