import { bitmapText, layoutBitmap, linesOf } from './font/bitmap-text'
import type { BitmapText } from './font/bitmap-text'
import { alignedX } from './lines'
import { COMMON, group, type Common, type Group, type Node } from './nodes'
import {
  context2d,
  fontOf,
  laidOut,
  setLetterSpacing,
  text,
  textSize,
  type Text,
} from './text'

/**
 * How a split puts its parts in their groups: line's `add`, given as a
 * value (`splitText(node, { add, signal })`), so line knows each part's
 * group; `signal` takes them out again. Each part's anchor is `[x, y]`
 * from 0 to 1, as a leaf's `anchor`: the top left (`[0, 0]`) by default.
 */
interface SplitOptions {
  readonly add: (
    parent: Group,
    child: Node,
    options: { readonly signal: AbortSignal },
  ) => void
  readonly signal: AbortSignal
  readonly charAnchor?: readonly [number, number]
  readonly wordAnchor?: readonly [number, number]
  readonly lineAnchor?: readonly [number, number]
}

/**
 * A `text` cut into a node per character, where each was drawn, as
 * Pixi's `SplitText`: `group` stands where the text stood (every common
 * field of it but its listeners), holding a group per line, a group per
 * word in each, and a `text` per character in each word. Each part's
 * anchor is the point at its `x, y`: it turns and scales around it.
 * Spaces have no node. The parts go in their groups with the `add`
 * given, until `signal` aborts. The text itself is left as it was; a
 * change to it is a new call.
 *
 *   const title = splitText(text('GAME OVER', { fontSize: 64 }), { add, signal, charAnchor: [0.5, 1] })
 *   add(stage, title.group, { signal })
 *   title.chars.forEach((c, i) => (c.rotation = Math.sin(now / 200 + i) * 0.2))
 */
export function splitText(
  node: Text,
  options: SplitOptions,
): { group: Group; chars: Text[]; words: Group[]; lines: Group[] } {
  if (typeof node.content !== 'string')
    throw new Error(
      'island: splitText cuts a text written in one style; this one is written in runs, each in its own: split the text of each run instead',
    )
  const ctx = context2d(1, 1)
  ctx.font = fontOf(node.style)
  setLetterSpacing(ctx, node.style)
  const layout = laidOut(node)
  return assembled(node, options, {
    block: textSize(node),
    pad: layout.inset,
    lineHeight: layout.lines[0]?.height ?? 0, // one style: every line as high
    lines: layout.lines.map((line) => ({
      content: line.pieces.map((piece) => piece.text).join(''),
      x: alignedX(node.style.align, line.width, layout.width),
      width: line.width,
    })),
    measure: (run) => ctx.measureText(run).width,
    char: (character, anchor) => {
      const made = text(character, {
        ...node.style,
        anchor,
        resolution: node.resolution,
      })
      return { node: made, size: textSize(made) }
    },
  })
}

/**
 * A `bitmapText` cut into a node per character, as `splitText` cuts a
 * `text`: each character a `bitmapText` of its own, sharing the font's
 * atlas, so a hundred of them still draw together.
 *
 *   const score = splitBitmapText(bitmapText(digits, '1200'), { add, signal, charAnchor: [0.5, 0.5] })
 */
export function splitBitmapText(
  node: BitmapText,
  options: SplitOptions,
): { group: Group; chars: BitmapText[]; words: Group[]; lines: Group[] } {
  const { lines, widths, width, lineHeight, measure } = linesOf(node)
  const { fontSize, fill, font } = node
  return assembled(node, options, {
    block: layoutBitmap(node),
    pad: 0,
    lineHeight,
    lines: lines.map((line, i) => ({
      content: line,
      x: alignedX(node.align, widths[i]!, width),
      width: widths[i]!,
    })),
    measure,
    char: (character, anchor) => {
      const fields = { fontSize, fill, lineHeight: node.lineHeight, anchor }
      const made = bitmapText(font, character, fields)
      return { node: made, size: layoutBitmap(made) }
    },
  })
}

/** What both kinds of text tell `assembled`: their block, lines and pad, how wide a run is, and a node for a character. */
interface Laid<C> {
  /** The whole node's size, what its anchor is taken of: a `text`'s letters and half its stroke. */
  readonly block: { readonly width: number; readonly height: number }
  /** Room around the glyphs inside every block (half a `text`'s stroke): a character's node has it too. */
  readonly pad: number
  readonly lineHeight: number
  /** Each line's text, where it starts in the block (past `pad`) and how wide it is. */
  readonly lines: readonly {
    readonly content: string
    readonly x: number
    readonly width: number
  }[]
  /** How wide a run of a line is, as the line lays it out, the kerning between its characters included. */
  readonly measure: (run: string) => number
  readonly char: (
    character: string,
    anchor: [number, number],
  ) => { node: C; size: { width: number; height: number } }
}

/**
 * The groups and character nodes, each part at its anchor: a part's
 * `x, y` is its anchor's place in its parent, and what it holds is
 * moved back by as much, so everything lands where the text drew it.
 */
function assembled<C extends Text | BitmapText>(
  node: Text | BitmapText,
  options: SplitOptions,
  laid: Laid<C>,
): { group: Group; chars: C[]; words: Group[]; lines: Group[] } {
  const [ax, ay] = node.anchor
  const [cx, cy] = options.charAnchor ?? [0, 0]
  const [wx, wy] = options.wordAnchor ?? [0, 0]
  const [lx, ly] = options.lineAnchor ?? [0, 0]
  const { pad, lineHeight: height, measure } = laid
  const { add, signal } = options
  const whole = group({
    // in the node's place, with its look: every common field but its listeners, which stay its own
    ...(Object.fromEntries(
      Object.keys(COMMON()).map((key) => [key, node[key as keyof Common]]),
    ) as unknown as Common),
    filters: [...node.filters],
    listeners: {},
  })
  const [chars, words, lines] = [[] as C[], [] as Group[], [] as Group[]]
  laid.lines.forEach((line, i) => {
    // a line where the text drew it, from the node's anchor; its words and their characters inside it
    const left = pad + line.x - ax * laid.block.width
    const top = pad + i * height - ay * laid.block.height
    const lineGroup = group({ x: left + lx * line.width, y: top + ly * height })
    let start = 0 // where each word starts in the line, in its characters
    for (const word of line.content.split(' ')) {
      if (!word) {
        start += 1 // a space after a space: no word between
        continue
      }
      // a part starts where the run through it ends less its own width: the kerning before it counted
      const wordLeft =
        measure(line.content.slice(0, start + word.length)) - measure(word)
      const width = measure(word)
      const wordGroup = group({
        x: wordLeft - lx * line.width + wx * width,
        y: (wy - ly) * height,
      })
      let at = start
      for (const character of word) {
        // the character's own block starts its pad before the glyph, as the text's does
        const through = line.content.slice(0, at + character.length)
        const charLeft = measure(through) - measure(character) - wordLeft - pad
        const { node: made, size } = laid.char(character, [cx, cy])
        made.x = charLeft - wx * width + cx * size.width
        made.y = -pad - wy * height + cy * size.height
        add(wordGroup, made, { signal })
        chars.push(made)
        at += character.length
      }
      add(lineGroup, wordGroup, { signal })
      words.push(wordGroup)
      start += word.length + 1 // the word and the space after it
    }
    add(whole, lineGroup, { signal })
    lines.push(lineGroup)
  })
  return { group: whole, chars, words, lines }
}
