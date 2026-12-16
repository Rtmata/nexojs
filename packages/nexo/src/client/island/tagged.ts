import type { RunStyle, TextRun } from './text'

/**
 * Text written with Pixi's tags, `<name>…</name>`, as a text's runs:
 * each tag `tagStyles` names gives the text inside it its style, nested
 * ones added up (the inner over the outer). A tag it doesn't name, a
 * closing tag that doesn't close the last open one, and a `<` with no
 * `>` after it (or another `<` first) stay as text, as Pixi's
 * `parseTaggedText` leaves them. Pure: what is drawn is the runs it
 * gives, which can be read and changed.
 *
 *   text(tagged('<bold>PixiJS</bold> ships tags', { bold: { fontWeight: 'bold' } }), { fontSize: 28 })
 */
export function tagged(
  markup: string,
  tagStyles: Readonly<Record<string, RunStyle>>,
): TextRun[] {
  const runs: TextRun[] = []
  const styles: RunStyle[] = [{}] // the style of each open tag, added up; the first is none
  const names: string[] = []
  let current = ''
  const close = () => {
    if (!current) return
    const style = styles[styles.length - 1]!
    runs.push(names.length ? { text: current, style } : { text: current })
    current = ''
  }
  let i = 0
  while (i < markup.length) {
    const char = markup[i]!
    const end = char === '<' ? markup.indexOf('>', i) : -1
    const nextOpen = char === '<' ? markup.indexOf('<', i + 1) : -1
    if (end === -1 || (nextOpen !== -1 && nextOpen < end)) {
      current += char
      i++
      continue
    }
    const tag = markup.slice(i + 1, end)
    const whole = markup.slice(i, end + 1)
    i = end + 1
    if (tag.startsWith('/')) {
      if (names.length && names[names.length - 1] === tag.slice(1).trim()) {
        close()
        names.pop()
        styles.pop()
      } else current += whole
      continue
    }
    const name = tag.trim()
    const style = Object.hasOwn(tagStyles, name) ? tagStyles[name] : undefined // a name every object has (toString) is no tag of tagStyles
    if (!style) {
      current += whole
      continue
    }
    close()
    names.push(name)
    styles.push({ ...styles[styles.length - 1], ...style })
  }
  close()
  return runs
}
