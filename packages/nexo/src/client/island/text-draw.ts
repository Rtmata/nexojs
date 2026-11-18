import type { BitmapText } from './font/bitmap-text'
import { layoutBitmap, type Placed } from './font/bitmap-text'
import type { Matrix } from './matrix'
import { batchFor, checkedResolution, counted, type Drawing } from './renderer'
import { premultiplied } from '../color/css'
import { boxOf, cornersOf } from './shapes'
import { paintText, type Text } from './text'
import { premultipliedTint, type Tint } from './tint'

/** A browser-drawn text's texture, made again only when what it shows changed. */
interface Made {
  key: string
  texture: unknown
  life: AbortController
  size: [number, number]
}

/** Draws a `text`: painted by the browser when it changed, then one quad. */
export function drawText(
  view: Drawing,
  node: Text,
  world: Matrix,
  tint: Tint,
): void {
  const texture = textTexture(view, node)
  if (tint[3] <= 0) return
  const rect = boxOf(node.anchor, node.width, node.height)
  view.backend.addQuad(batchFor(view, 'plain'), texture, {
    corners: cornersOf(rect, world),
    tint: premultipliedTint(tint),
  })
}

function textTexture(view: Drawing, node: Text): unknown {
  const resolution = checkedResolution(node.resolution ?? view.resolution) // the text's own, or the draw's
  const key = JSON.stringify([node.content, node.style, resolution])
  const made = view.made.get(node) as Made | undefined
  if (made?.key === key) return made.texture
  const painted = paintText(node, resolution)
  Object.assign(node, { width: painted.width, height: painted.height })
  const size: [number, number] = [painted.canvas.width, painted.canvas.height]
  if (made && made.size[0] === size[0] && made.size[1] === size[1])
    return reuse(view, made, painted.canvas, key)
  return fresh(view, node, painted.canvas, { key, size, made })
}

/** Same size: the texture keeps its place and takes the new pixels. */
function reuse(
  view: Drawing,
  made: Made,
  canvas: TexImageSource,
  key: string,
): unknown {
  view.backend.upload(view.gpu, made.texture, canvas)
  made.key = key
  return made.texture
}

/** Another size: a new texture; the old one is freed. */
function fresh(
  view: Drawing,
  node: Text,
  canvas: TexImageSource,
  next: { key: string; size: [number, number]; made?: Made },
): unknown {
  next.made?.life.abort()
  const life = new AbortController()
  const signal = AbortSignal.any([view.signal, life.signal])
  const texture = view.backend.texture(view.gpu, canvas, {
    scaleMode: 'linear',
    signal,
  })
  counted(view, 'textures', signal)
  view.made.set(node, { key: next.key, size: next.size, texture, life })
  return texture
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
  const quad = glyphQuad(node, world, tint)
  const kind = node.font.distanceRange === null ? 'plain' : 'sdf'
  const [batch, atlas] = [batchFor(view, kind), atlasOf(view, node)]
  for (const glyph of layout.glyphs)
    view.backend.addQuad(batch, atlas, quad(glyph))
}

/** A glyph's quad: moved by the anchor, through the world, in the fill times the tint. */
function glyphQuad(node: BitmapText, world: Matrix, inherited: Tint) {
  const [dx, dy] = [node.anchor[0] * node.width, node.anchor[1] * node.height]
  const [r, g, b, a] = premultiplied(node.fill, 'island')
  const [tr, tg, tb, ta] = premultipliedTint(inherited)
  const tint = [r * tr, g * tg, b * tb, a * ta] as const
  return ({ rect: [l, t, r, b], uv }: Placed) => {
    const moved = [l - dx, t - dy, r - dx, b - dy] as const
    return { corners: cornersOf(moved, world), uv, tint }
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
