/**
 * Lines of `content`: its own line breaks, and, with `width`, words moved
 * to the next line when the line would grow past it (a word longer than
 * `width` keeps a line of its own). `measure` says how wide a run of text is.
 *
 *   wrapLines('to be or not', (s) => s.length * 10, 50) // ['to be', 'or', 'not']
 */
export function wrapLines(
  content: string,
  measure: (text: string) => number,
  width?: number,
): string[] {
  const paragraphs = content.split('\n')
  if (width === undefined) return paragraphs
  return paragraphs.flatMap((line) => wrapped(line, measure, width))
}

function wrapped(
  line: string,
  measure: (text: string) => number,
  width: number,
): string[] {
  const lines: string[] = []
  let current = ''
  for (const word of line.split(' ')) {
    const tried = current ? `${current} ${word}` : word
    if (current && measure(tried) > width)
      [lines[lines.length], current] = [current, word]
    else current = tried
  }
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
