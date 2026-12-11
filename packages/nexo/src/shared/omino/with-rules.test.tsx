import { describe, expect, test } from 'bun:test'
import { nameFromText } from '../markup/name-from-text'
import { render } from './render'
import { withRules } from './with-rules'

describe('withRules', () => {
  test("writes its rules once per page, as a sheet named by them, with the page's nonce, and the markup as it is", async () => {
    const rules = ['.a { color: red }', '.b { color: blue }']
    const html = await (
      await render(
        <html>
          <head></head>
          <body>
            {withRules([...rules, rules[0]!], <p class="a">a</p>)}
            {withRules(rules, <p class="b">b</p>)}
          </body>
        </html>,
        { nonce: 'r4nd0m' },
      )
    ).text()
    const css = rules.join('\n')

    expect(html).toBe(
      `<!doctype html><html><head><style nonce="r4nd0m" data-sheet="${nameFromText('omino-rules', css)}">${css}</style></head><body><p class="a">a</p><p class="b">b</p></body></html>`,
    )
  })
})
