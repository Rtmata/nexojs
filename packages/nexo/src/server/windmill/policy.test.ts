import { describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { policyInPage, type BuiltScripts } from './policy'

const hashOf = (text: string) =>
  `sha256-${createHash('sha256').update(text).digest('base64')}`

/** The build's scripts: one file, `/_built/app.js`, importing one chunk. */
const built: BuiltScripts = {
  integrityOf: (src) =>
    src === '/_built/app.js'
      ? 'sha256-app'
      : src === '/_built/chunk.js'
        ? 'sha256-chunk'
        : null,
  chunksOf: (src) => (src === '/_built/app.js' ? ['/_built/chunk.js'] : []),
}

const byNonce = {
  enforced: "script-src 'nonce-n1' 'strict-dynamic'; style-src 'nonce-n1'",
  reportOnly: null,
}

describe('policyInPage', () => {
  test("an inline script or style without the answer's nonce gets no hash: the policy that blocked it live still blocks it", () => {
    const page = policyInPage(
      `<script nonce="n1">ours()</script><script>fetch('//x?'+document.cookie)</script>` +
        `<style nonce="n1">p{}</style><style>q{}</style><script nonce="other">theirs()</script>`,
      byNonce,
      built,
    )

    expect(page.html).toContain(
      `content="script-src '${hashOf('ours()')}' 'strict-dynamic'; style-src '${hashOf('p{}')}'"`,
    )
  })

  test('a built script that already has an integrity is still named by it', () => {
    const page = policyInPage(
      `<script nonce="n1" src="/_built/app.js" integrity="sha384-written"></script>`,
      { enforced: "script-src 'nonce-n1'", reportOnly: null },
      built,
    )

    expect(page.html).toContain(`content="script-src 'sha384-written' `)
    expect(page.html).toContain('integrity="sha384-written"')
  })

  test('an import map holding </script> is written so it never closes its element', () => {
    const own = { imports: { x: '/assets/</script>.js' } }
    const page = policyInPage(
      `<script type="importmap" nonce="n1">${JSON.stringify(own).replaceAll('<', '\\u003c')}</script>`, // as the app writes it, escaped
      byNonce,
      built,
    )
    const map = /<script type="importmap">([\s\S]*?)<\/script>/.exec(page.html)!

    expect(JSON.parse(map[1]!).imports).toEqual(own.imports)
    expect(page.html).toContain(`'${hashOf(map[1]!)}'`)
  })

  test("an import map whose integrity holds something other than text fails, as one that isn't JSON", () => {
    expect(() =>
      policyInPage(
        `<script type="importmap" nonce="n1">{"integrity":{"/_built/chunk.js":true}}</script><script nonce="n1" src="/_built/app.js"></script>`,
        byNonce,
        built,
      ),
    ).toThrow("has an import map that isn't a JSON object")
  })
  test('each policy names by hash only the inline scripts that carry its own nonce', () => {
    const page = policyInPage(
      `<script nonce="n1">enforced()</script><script nonce="n2">reported()</script>`,
      {
        enforced: "script-src 'nonce-n1'",
        reportOnly: "script-src 'nonce-n2'",
      },
      built,
    )

    expect(page.html).toContain(
      `content="script-src '${hashOf('enforced()')}'"`,
    )
    expect(page.reportOnlyHashes.scripts).toEqual([hashOf('reported()')])
  })
})
