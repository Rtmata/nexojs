import { sheet, type Sheet } from './sheet'

/**
 * The app's own styles for plain elements (`h1`, `a`, `table`), in
 * `glyph.elements`: above glyph's `base`, so they always win over it, and
 * below tokens, themes and recipes, so a recipe's class always wins over
 * them, whichever sheet the page meets first. `css` is written as it is;
 * `name` keeps two sheets of the app apart.
 *
 *   const type = elements('app', 'h1 { font-size: 2.5rem; }')
 *   static styles = [reset, tokens, base(tokens), type, button]
 */
/* @__NO_SIDE_EFFECTS__ */
export function elements(name: string, css: string): Sheet {
  return sheet(`glyph.elements(${name})`, 'glyph.elements', css)
}
