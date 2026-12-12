import { expect, test } from 'bun:test'
import { elements } from './elements'

test("elements: the app's own element styles, in glyph.elements, above glyph's base and below the tokens", () => {
  const app = elements('app', 'h1 {\n  font-size: 2rem;\n}')
  expect(app).toEqual({
    name: 'glyph.elements(app)',
    css: `@layer glyph.reset, glyph.base, glyph.elements, glyph.tokens, glyph.themes, glyph.recipes;
@layer glyph.elements {
  h1 {
    font-size: 2rem;
  }
}
`,
  })
})
