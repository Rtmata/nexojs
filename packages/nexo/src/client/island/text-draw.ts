import type { BitmapText } from './font/bitmap-text'
import { layoutBitmap, type Placed } from './font/bitmap-text'
import type { Matrix } from './matrix'
import { batchFor, type Renderer } from './renderer'
import { cornersOf } from './shapes'
import { paintText, type Text } from './text'

/** A browser-drawn text's texture, made again only when what it shows changed. */
interface Made {
  key: string
  texture: unknown
  life: AbortController
  size: [number, number]
}

/** Draws a `text`: painted by the browser when it changed, then one quad. */
export function drawText(
  view: Renderer,
  node: Text,
  world: Matrix,
  alpha: number,
): void {
  const texture = textTexture(view, node)
  if (alpha <= 0) return
  const rect = boxOf(node.pivot, node.width, node.height)
  const tint = [alpha, alpha, alpha, alpha] as const
  view.backend.addQuad(batchFor(view, 'plain'), texture, {
    corners: cornersOf(rect, world),
    tint,
  })
}

function textTexture(view: Renderer, node: Text): unknown {
  const key = JSON.stringify([node.content, node.style, view.resolution])
  const made = view.made.get(node) as Made | undefined
  if (made?.key === key) return made.texture
  const painted = paintText(node, view.resolution)
  Object.assign(node, { width: painted.width, height: painted.height })
  const size: [number, number] = [painted.canvas.width, painted.canvas.height]
  if (made && made.size[0] === size[0] && made.size[1] === size[1])
    return reuse(view, made, painted.canvas, key)
  return fresh(view, node, painted.canvas, { key, size, made })
}

/** Same size: the texture keeps its place and takes the new pixels. */
function reuse(
  view: Renderer,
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
  view: Renderer,
  node: Text,
  canvas: TexImageSource,
  next: { key: string; size: [number, number]; made?: Made },
): unknown {
  next.made?.life.abort()
  const life = new AbortController()
  const signal = AbortSignal.any([view.signal, life.signal])
  const texture = view.backend.texture(view.gpu, canvas, {
    filter: 'linear',
    signal,
  })
  view.made.set(node, { key: next.key, size: next.size, texture, life })
  return texture
}

/** Draws a `bitmapText`: its glyphs as quads in the signed-distance batch. */
export function drawBitmapText(
  view: Renderer,
  node: BitmapText,
  world: Matrix,
  alpha: number,
): void {
  const layout = layoutBitmap(node)
  Object.assign(node, { width: layout.width, height: layout.height })
  if (alpha <= 0) return
  const quad = glyphQuad(node, world, alpha)
  const [batch, atlas] = [batchFor(view, 'sdf'), atlasOf(view, node)]
  for (const glyph of layout.glyphs)
    view.backend.addQuad(batch, atlas, quad(glyph))
}

type Color = [number, number, number, number]

/** A glyph's quad: moved by the pivot, through the world, in the fill times alpha. */
function glyphQuad(node: BitmapText, world: Matrix, alpha: number) {
  const [dx, dy] = [node.pivot[0] * node.width, node.pivot[1] * node.height]
  const tint = node.fill.map((c) => c * alpha) as Color
  return ({ rect: [l, t, r, b], uv }: Placed) => {
    const moved = [l - dx, t - dy, r - dx, b - dy] as const
    return { corners: cornersOf(moved, world), uv, tint }
  }
}

/** The font's atlas as a texture on this renderer, made once. */
function atlasOf(view: Renderer, node: BitmapText): unknown {
  const known = view.made.get(node.font)
  if (known) return known
  const made = view.backend.texture(view.gpu, node.font.atlas, {
    filter: 'linear',
    signal: view.signal,
  })
  view.made.set(node.font, made)
  return made
}

/** A block's rectangle around its pivot. */
function boxOf(
  pivot: [number, number],
  width: number,
  height: number,
): [number, number, number, number] {
  const [left, top] = [0 - pivot[0] * width, 0 - pivot[1] * height]
  return [left, top, left + width, top + height]
}
