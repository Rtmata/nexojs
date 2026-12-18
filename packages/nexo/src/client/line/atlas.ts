import type { Frame } from './nodes'

/** What an atlas file says: where its image is, each frame by name, its animations, and its resolution. */
export interface AtlasSheet {
  /** The image's URL, resolved against the atlas file's own. */
  readonly image: string
  readonly frames: Record<string, Frame>
  /** Each animation's frames in order, by its name. */
  readonly animations: Record<string, Frame[]>
  /** Each frame's ms, by its name, for the frames the file gives one (Aseprite's `duration`). */
  readonly durations: Record<string, number>
  /**
   * How many of the image's pixels make one scene pixel: its `meta.scale`,
   * 1 when left out; 0.5 for a sheet packed at half size (AssetPack's
   * `@0.5x`). Its frames stay in the image's pixels; give it to the
   * texture (`resolution`) and a sprite draws at the full-size sheet's size.
   */
  readonly resolution: number
}

/** One frame as TexturePacker writes it; its numbers checked as they are read. */
interface PackedFrame {
  readonly filename?: string
  readonly frame?: { x?: unknown; y?: unknown; w?: unknown; h?: unknown }
  readonly rotated?: boolean
  readonly trimmed?: boolean
  /** Where the trimmed rectangle sat in the picture before trimming. */
  readonly spriteSourceSize?: { x?: unknown; y?: unknown }
  /** The picture's size before trimming. */
  readonly sourceSize?: { w?: unknown; h?: unknown }
  /** How many ms it shows, as Aseprite writes it. */
  readonly duration?: unknown
}

/**
 * A TexturePacker JSON atlas (`frames` as an object by name, or as a list
 * with `filename`), read into frames, and its `animations` (lists of frame
 * names) into lists of frames. A trimmed frame keeps where its rectangle
 * sat and the size it was before trimming, so a sprite draws it in its
 * place. A rotated frame is read as Pixi's Spritesheet reads it: its
 * rectangle with the sides swapped, as it lies in the image, and `turn`
 * 2, so a sprite draws it upright. `meta.scale` is its `resolution`,
 * read as Pixi's Spritesheet reads it (a string, as TexturePacker writes it).
 */
export function readAtlas(json: unknown, url: string): AtlasSheet {
  const { frames, meta, animations } = (json ?? {}) as Packed
  if (typeof meta?.image !== 'string')
    throw new Error(`line: ${url} names no meta.image`)
  const entries = entriesOf(frames, url)
  const named = Object.fromEntries(
    entries.map(([name, packed]) => [name, frameOf(url, name, packed)]),
  )
  const resolution = meta.scale === undefined ? 1 : parseFloat(`${meta.scale}`)
  if (!(Number.isFinite(resolution) && resolution > 0))
    throw new Error(
      `line: ${url}'s meta.scale is ${JSON.stringify(meta.scale)}; it's a number above 0 (TexturePacker writes "0.5" for a half-size sheet), or left out for 1`,
    )

  // each animation's frame names, read into its frames; fromEntries and
  // hasOwn, so a name from the file (__proto__, constructor) is only a name
  const animated = Object.fromEntries(
    Object.entries(animations ?? {}).map(([name, list]) => {
      if (!Array.isArray(list))
        throw new Error(
          `line: ${url}'s animation "${name}" is not a list of frame names`,
        )
      const frames = list.map((frame: unknown) => {
        const key = String(frame)
        if (Object.hasOwn(named, key)) return named[key]!
        throw new Error(
          `line: ${url}'s animation "${name}" names the frame "${frame}", which it doesn't have`,
        )
      })
      return [name, frames]
    }),
  )

  return {
    image: new URL(meta.image, url).href,
    frames: named,
    animations: animated,
    durations: Object.fromEntries(
      entries.flatMap(([name, { duration }]) => {
        if (duration === undefined) return []
        if (typeof duration === 'number' && duration > 0 && duration < Infinity)
          return [[name, duration]]
        throw new Error(
          `line: ${url}'s frame "${name}" has duration ${JSON.stringify(duration)}; it's a number of ms above 0`,
        )
      }),
    ),
    resolution,
  }
}

/** The file as TexturePacker writes it, before anything is checked. */
interface Packed {
  readonly frames?: unknown
  readonly meta?: { readonly image?: unknown; readonly scale?: unknown }
  readonly animations?: Record<string, unknown>
}

/** The frames as `[name, packed]`, from either form; the list form's names checked, as two can't share one. */
function entriesOf(frames: unknown, url: string): [string, PackedFrame][] {
  if (frames && typeof frames === 'object' && !Array.isArray(frames))
    return Object.entries(frames as Record<string, PackedFrame>)
  if (!Array.isArray(frames)) throw new Error(`line: ${url} has no frames`)
  const seen = new Set<string>()
  return frames.map((packed: PackedFrame, i): [string, PackedFrame] => {
    const name = packed?.filename
    if (typeof name !== 'string')
      throw new Error(`line: ${url}'s frame ${i} has no filename`)
    if (seen.has(name))
      throw new Error(`line: ${url} names the frame "${name}" twice`)
    seen.add(name)
    return [name, packed]
  })
}

/** A frame as TexturePacker packed it, read into a `Frame`: its rectangle, and where it sat before trimming or turning. */
function frameOf(url: string, name: string, packed: PackedFrame): Frame {
  if (!packed?.frame)
    throw new Error(
      `line: ${url}'s frame "${name}" has no "frame" rectangle ({ x, y, w, h })`,
    )
  const pixels = (field: string, value: unknown): number => {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    throw new Error(
      `line: ${url}'s frame "${name}" has ${field} ${JSON.stringify(value)}; it's a number of pixels`,
    )
  }
  const { frame } = packed
  const x = pixels('frame.x', frame.x)
  const y = pixels('frame.y', frame.y)
  const w = pixels('frame.w', frame.w)
  const h = pixels('frame.h', frame.h)
  if (!packed.trimmed && !packed.rotated) return [x, y, w, h]
  // where it sat in its picture and the picture's size, upright; an untrimmed one is its whole picture
  const { spriteSourceSize: at, sourceSize: size } = packed
  const trim = packed.trimmed
    ? at &&
      size && {
        x: pixels('spriteSourceSize.x', at.x),
        y: pixels('spriteSourceSize.y', at.y),
        w: pixels('sourceSize.w', size.w),
        h: pixels('sourceSize.h', size.h),
      }
    : { x: 0, y: 0, w, h }
  if (!trim)
    throw new Error(
      `line: ${url}'s frame "${name}" is trimmed but has no spriteSourceSize or sourceSize; export the atlas again`,
    )
  if (!packed.rotated) return [x, y, w, h, trim.x, trim.y, trim.w, trim.h]
  // TexturePacker gives a rotated frame's size upright; in the image its sides are swapped
  return [x, y, h, w, trim.x, trim.y, trim.w, trim.h, 2]
}
