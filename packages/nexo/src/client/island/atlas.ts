import type { Frame } from './nodes'

/** What an atlas file says: where its image is, and each frame by name. */
export interface AtlasSheet {
  /** The image's URL, resolved against the atlas file's own. */
  readonly image: string
  readonly frames: Record<string, Frame>
}

/** One frame as TexturePacker writes it. */
interface PackedFrame {
  readonly filename?: string
  readonly frame: { x: number; y: number; w: number; h: number }
  readonly rotated?: boolean
}

/**
 * A TexturePacker JSON atlas (`frames` as an object by name, or as a list
 * with `filename`), read into frames. A rotated frame is refused: island
 * draws frames upright. A trimmed frame is drawn as its `frame` says,
 * without the transparent border trimming took off.
 */
export function readAtlas(json: unknown, url: string): AtlasSheet {
  const { frames, meta } = (json ?? {}) as Packed
  if (typeof meta?.image !== 'string')
    throw new Error(`island: ${url} names no meta.image`)
  const named = entriesOf(frames, url).map(read(url))
  return {
    image: new URL(meta.image, url).href,
    frames: Object.fromEntries(named),
  }
}

/** The file as TexturePacker writes it, before anything is checked. */
interface Packed {
  readonly frames?: unknown
  readonly meta?: { readonly image?: unknown }
}

/** The frames as `[name, packed]`, from either form. */
function entriesOf(frames: unknown, url: string): [string, PackedFrame][] {
  if (Array.isArray(frames))
    return frames.map((f: PackedFrame) => [f.filename ?? '', f])
  if (frames && typeof frames === 'object')
    return Object.entries(frames as Record<string, PackedFrame>)
  throw new Error(`island: ${url} has no frames`)
}

function read(url: string) {
  return ([name, packed]: [string, PackedFrame]): [string, Frame] => {
    if (packed.rotated)
      throw new Error(
        `island: ${url}'s frame "${name}" is rotated; pack the atlas without rotation`,
      )
    const { x, y, w, h } = packed.frame
    return [name, [x, y, w, h]]
  }
}
