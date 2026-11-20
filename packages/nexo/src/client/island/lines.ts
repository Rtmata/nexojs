/**
 * Lines of `content`: its own line breaks, and, with `width`, words moved
 * to the next line when the line would grow past it (a word longer than
 * `width` keeps a line of its own, or with `breakWords` is cut where it
 * stops fitting). `measure` says how wide a run of text is.
 *
 *   wrapLines('to be or not', (s) => s.length * 10, 50) // ['to be', 'or', 'not']
 */
export function wrapLines(
  content: string,
  measure: (text: string) => number,
  width?: number,
  breakWords = false,
): string[] {
  const paragraphs = content.split('\n')
  if (width === undefined) return paragraphs
  const isSpace = (c: string) => c === ' '
  const measured = (units: readonly string[]) => measure(units.join(''))
  return paragraphs.flatMap((line) =>
    wrapUnits([...line], measured, width, breakWords, isSpace).map((units) =>
      units.join(''),
    ),
  )
}

/**
 * One paragraph's units (characters, or characters with their style) in
 * lines no wider than `width`: cut into words at the units `isSpace`
 * says, each word moved to the next line when the line would grow past
 * the width with it. A word wider than the width alone keeps a line of
 * its own; with `breakWords` it starts a line and is cut where it stops
 * fitting, its pieces on lines of their own, the last one going on, as
 * Pixi's `breakWords` cuts it. What `text` and `bitmapText` both wrap
 * with.
 */
export function wrapUnits<T>(
  line: readonly T[],
  measure: (units: readonly T[]) => number,
  width: number,
  breakWords: boolean,
  isSpace: (unit: T) => boolean,
): T[][] {
  const words: T[][] = [[]]
  const gaps: T[] = []
  for (const unit of line)
    if (isSpace(unit)) {
      gaps.push(unit)
      words.push([])
    } else words[words.length - 1]!.push(unit)
  const lines: T[][] = []
  let current: T[] = []
  words.forEach((word, i) => {
    if (breakWords && measure(word) > width) {
      // too wide alone: it starts a line, and each piece that fills one is a line of its own
      if (current.length) lines.push(current)
      let piece: T[] = []
      for (const unit of word) {
        if (piece.length && measure([...piece, unit]) > width) {
          lines.push(piece)
          piece = []
        }
        piece.push(unit)
      }
      current = piece
      return
    }
    const tried = current.length ? [...current, gaps[i - 1]!, ...word] : word
    if (current.length && measure(tried) > width) {
      lines.push(current)
      current = word
    } else current = tried
  })
  return [...lines, current]
}

/** Where a line of `lineWidth` starts in a block `blockWidth` wide. */
export function alignedX(
  align: 'left' | 'center' | 'right',
  lineWidth: number,
  blockWidth: number,
): number {
  if (align === 'center') return (blockWidth - lineWidth) / 2
  return align === 'right' ? blockWidth - lineWidth : 0
}
