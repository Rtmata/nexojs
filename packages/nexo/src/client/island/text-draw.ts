import type { BitmapText } from './font/bitmap-text'
import { layoutBitmap, type Placed } from './font/bitmap-text'
import type { Matrix } from './matrix'
import { batchFor, checkedResolution, counted, type Drawing } from './renderer'
import { premultiplied } from '../color/css'
import { boxOf, cornersOf, snapped, WHOLE_PIXELS } from './shapes'
import { laidOut, paintText, type Box, type Layout, type Text } from './text'
import { premultipliedTint, type Tint } from './tint'

/** A browser-drawn text's texture, made again only when what it shows changed. */
interface Made {
  key: string
  texture: unknown
  life: AbortController
  size: [number, number]
  /** The layout it was painted from: another (a web font arrived) paints it again. */
  layout: Layout
  /** How the texture is read: a text's `scaleMode` when it was made. */
  scaleMode: Text['scaleMode']
  /** The painted canvas in CSS pixels, and where the text's box is in it. */
  painted: { width: number; height: number; box: Box }
}

/** Draws a `text`: painted by the browser when it changed, then one quad. */
export function drawText(
  view: Drawing,
  node: Text,
  world: Matrix,
  tint: Tint,
): void {
  const { texture, painted } = textTexture(view, node)
  if (tint[3] <= 0) return
  // the box is the letters' (the anchor's); the picture reaches past it, where the shadow and a trimmed line are
  const [left, top] = boxOf(node.anchor, node.width, node.height)
  const [x, y] = [left - painted.box.x, top - painted.box.y]
  const rect = [x, y, x + painted.width, y + painted.height] as const
  const placed = cornersOf(rect, world)
  const own = node.roundPixels && !view.grid // the renderer's grid snaps every vertex already
  view.backend.addQuad(batchFor(view, 'plain'), texture, {
    corners: own ? snapped(placed, WHOLE_PIXELS) : placed,
    tint: premultipliedTint(tint),
  })
}

function textTexture(view: Drawing, node: Text): Made {
  const resolution = checkedResolution(node.resolution ?? view.resolution) // the text's own, or the draw's
  const { scaleMode } = node
  const key = JSON.stringify([node.content, node.style, resolution, scaleMode])
  const layout = laidOut(node)
  const made = view.made.get(node) as Made | undefined
  if (made?.key === key && made.layout === layout) return made
  const painted = paintText(node, resolution)
  Object.assign(node, { width: painted.box.width, height: painted.box.height })
  const placed = {
    width: painted.width,
    height: painted.height,
    box: painted.box,
  }
  const size: [number, number] = [painted.canvas.width, painted.canvas.height]
  const same =
    made?.scaleMode === scaleMode &&
    made.size[0] === size[0] &&
    made.size[1] === size[1]
  if (made && same) {
    reuse(view, made, painted.canvas, key)
    Object.assign(made, { painted: placed, layout })
    return made
  }
  return fresh(view, node, painted.canvas, {
    key,
    size,
    made,
    painted: placed,
    layout,
  })
}

/** Same size: the texture keeps its place and takes the new pixels. */
function reuse(
  view: Drawing,
  made: Made,
  canvas: TexImageSource,
  key: string,
): void {
  view.backend.upload(view.gpu, made.texture, canvas)
  made.key = key
}

/** Another size: a new texture; the old one is freed. */
function fresh(
  view: Drawing,
  node: Text,
  canvas: TexImageSource,
  next: {
    key: string
    size: [number, number]
    made?: Made
    painted: Made['painted']
    layout: Layout
  },
): Made {
  next.made?.life.abort()
  const life = new AbortController()
  const signal = AbortSignal.any([view.signal, life.signal])
  const { scaleMode } = node
  const texture = view.backend.texture(view.gpu, canvas, { scaleMode, signal })
  counted(view, 'textures', signal)
  const made = {
    key: next.key,
    size: next.size,
    scaleMode,
    texture,
    life,
    painted: next.painted,
    layout: next.layout,
  }
  view.made.set(node, made)
  return made
}

/** Draws a `bitmapText`: its glyphs as quads, in the signed-distance batch or, for a font of plain pixels, the plain one. */
export function drawBitmapText(
  view: Drawing,
  node: BitmapText,
  world: Matrix,
  tint: Tint,
): void {
  const layout = layoutBitmap(node)
  Object.assign(node, { width: layout.width, height: layout.height })
  if (tint[3] <= 0) return
  const quad = glyphQuad(node, world, tint, node.roundPixels && !view.grid) // the renderer's grid snaps every vertex already
  const kind = node.font.distanceRange === null ? 'plain' : 'sdf'
  const [batch, atlas] = [batchFor(view, kind), atlasOf(view, node)]
  for (const glyph of layout.glyphs)
    view.backend.addQuad(batch, atlas, quad(glyph))
}

/** A glyph's quad: moved by the anchor, through the world, in the fill times the tint. */
function glyphQuad(
  node: BitmapText,
  world: Matrix,
  inherited: Tint,
  round: boolean,
) {
  const [dx, dy] = [node.anchor[0] * node.width, node.anchor[1] * node.height]
  const [r, g, b, a] = premultiplied(node.fill, 'island')
  const [tr, tg, tb, ta] = premultipliedTint(inherited)
  const tint = [r * tr, g * tg, b * tb, a * ta] as const
  return ({ rect: [l, t, r, b], uv }: Placed) => {
    const moved = [l - dx, t - dy, r - dx, b - dy] as const
    const placed = cornersOf(moved, world)
    const corners = round ? snapped(placed, WHOLE_PIXELS) : placed
    return { corners, uv, tint }
  }
}

/** The font's atlas as a texture on this renderer, made once, freed with the font or the renderer. */
function atlasOf(view: Drawing, node: BitmapText): unknown {
  const { signal, fontFamily } = node.font
  if (signal.aborted) throw ended(fontFamily)
  // a render group's recording points at the atlas from now on: when the
  // font ends, the atlas is freed and so is the recording, and the next
  // draw records the group again, which throws here if the text is
  // still in it. The listener goes with the recording.
  const recording = view.recording
  if (recording) {
    const stale = () => recording.life.abort()
    const until = { once: true, signal: recording.signal }
    signal.addEventListener('abort', stale, until)
  }
  return view.made.get(node.font) ?? madeAtlas(view, node)
}

function madeAtlas(view: Drawing, node: BitmapText): unknown {
  const life = AbortSignal.any([view.signal, node.font.signal])
  // plain pixels (a pixel font) stay crisp; distances are read between texels
  const scaleMode = node.font.distanceRange === null ? 'nearest' : 'linear'
  const options = { scaleMode, signal: life } as const
  const made = view.backend.texture(view.gpu, node.font.atlas, options)
  counted(view, 'textures', life)
  view.made.set(node.font, made)
  return made
}

function ended(fontFamily: string): Error {
  return new Error(
    `island: the bitmap font ${fontFamily} was ended (its signal aborted); make another to draw with it`,
  )
}
