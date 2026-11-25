import type { Frame } from './nodes'

/** What an atlas file says: where its image is, each frame by name, and its animations. */
export interface AtlasSheet {
  /** The image's URL, resolved against the atlas file's own. */
  readonly image: string
  readonly frames: Record<string, Frame>
  /** Each animation's frames in order, by its name. */
  readonly animations: Record<string, Frame[]>
  /** Each frame's ms, by its name, for the frames the file gives one (Aseprite's `duration`). */
  readonly durations: Record<string, number>
}

/** One frame as TexturePacker writes it. */
interface PackedFrame {
  readonly filename?: string
  readonly frame: { x: number; y: number; w: number; h: number }
  readonly rotated?: boolean
  readonly trimmed?: boolean
  /** Where the trimmed rectangle sat in the picture before trimming. */
  readonly spriteSourceSize?: { x: number; y: number }
  /** The picture's size before trimming. */
  readonly sourceSize?: { w: number; h: number }
  /** How many ms it shows, as Aseprite writes it. */
  readonly duration?: number
}

/**
 * A TexturePacker JSON atlas (`frames` as an object by name, or as a list
 * with `filename`), read into frames, and its `animations` (lists of frame
 * names) into lists of frames. A trimmed frame keeps where its rectangle
 * sat and the size it was before trimming, so a sprite draws it in its
 * place. A rotated frame is read as Pixi's Spritesheet reads it: its
 * rectangle with the sides swapped, as it lies in the image, and `turn`
 * 2, so a sprite draws it upright.
 */
export function readAtlas(json: unknown, url: string): AtlasSheet {
  const { frames, meta, animations } = (json ?? {}) as Packed
  if (typeof meta?.image !== 'string')
    throw new Error(`line: ${url} names no meta.image`)
  const entries = entriesOf(frames, url)
  const named = Object.fromEntries(entries.map(read(url)))
  return {
    image: new URL(meta.image, url).href,
    frames: named,
    animations: Object.fromEntries(
      Object.entries(animations ?? {}).map(([name, list]) => [
        name,
        list.map((frame) => {
          const found = named[frame]
          if (found) return found
          throw new Error(
            `line: ${url}'s animation "${name}" names the frame "${frame}", which it doesn't have`,
          )
        }),
      ]),
    ),
    durations: Object.fromEntries(
      entries.flatMap(([name, packed]) =>
        packed.duration === undefined ? [] : [[name, packed.duration]],
      ),
    ),
  }
}

/** The file as TexturePacker writes it, before anything is checked. */
interface Packed {
  readonly frames?: unknown
  readonly meta?: { readonly image?: unknown }
  readonly animations?: Record<string, string[]>
}

/** The frames as `[name, packed]`, from either form. */
function entriesOf(frames: unknown, url: string): [string, PackedFrame][] {
  if (Array.isArray(frames))
    return frames.map((f: PackedFrame) => [f.filename ?? '', f])
  if (frames && typeof frames === 'object')
    return Object.entries(frames as Record<string, PackedFrame>)
  throw new Error(`line: ${url} has no frames`)
}

function read(url: string) {
  return ([name, packed]: [string, PackedFrame]): [string, Frame] => {
    const { x, y, w, h } = packed.frame
    if (!packed.trimmed && !packed.rotated) return [name, [x, y, w, h]]
    // where it sat in its picture and the picture's size, upright; an untrimmed one is its whole picture
    const { spriteSourceSize: at, sourceSize: size } = packed
    const trim = packed.trimmed
      ? at && size && { x: at.x, y: at.y, w: size.w, h: size.h }
      : { x: 0, y: 0, w, h }
    if (!trim)
      throw new Error(
        `line: ${url}'s frame "${name}" is trimmed but has no spriteSourceSize or sourceSize; export the atlas again`,
      )
    if (!packed.rotated)
      return [name, [x, y, w, h, trim.x, trim.y, trim.w, trim.h]]
    // TexturePacker gives a rotated frame's size upright; in the image its sides are swapped
    return [name, [x, y, h, w, trim.x, trim.y, trim.w, trim.h, 2]]
  }
}
