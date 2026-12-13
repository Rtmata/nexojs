import { describe, expect, test } from 'bun:test'
import { nameFromText } from '../markup/name-from-text'
import { Img } from './img'
import { render, type RenderOptions } from './render'
import type { Child } from './element'

/** What render() answers, as text without its doctype. */
async function renderedHtml(tree: Child, options?: RenderOptions) {
  const html = await (await render(tree, options)).text()
  return html.replace(/^<!doctype html>/, '')
}

describe('Img', () => {
  test("writes the variants as srcset, the size, lazy and async loading, and the placeholder as a class rule in head (withRules' sheet), with no style attribute", async () => {
    const html = await renderedHtml(
      <html>
        <head></head>
        <body>
          <Img
            src="/_built/images/pong-1280.webp"
            srcset={[
              { url: '/_built/images/pong-480.webp', width: 480 },
              { url: '/_built/images/pong-1280.webp', width: 1280 },
            ]}
            sizes="(max-width: 600px) 480px, 1280px"
            width={1280}
            height={720}
            placeholder="data:image/png;base64,AAAA"
            alt="Pong cabinet"
          />
        </body>
      </html>,
    )
    const name = /class="(omino-img-[0-9a-z]+)"/.exec(html)?.[1]
    const rule = `.${name} { background-image: url("data:image/png;base64,AAAA"); background-size: cover }`

    expect(html).toContain(
      `<head><style data-sheet="${nameFromText('omino-rules', rule)}">${rule}</style></head>`,
    )
    expect(html).toContain(
      `<img src="/_built/images/pong-1280.webp" srcset="/_built/images/pong-480.webp 480w, /_built/images/pong-1280.webp 1280w" sizes="(max-width: 600px) 480px, 1280px" width="1280" height="720" alt="Pong cabinet" loading="lazy" decoding="async" class="${name}">`,
    )
    expect(html).not.toContain('style=')
  })

  test('without variants or a placeholder writes a plain img; loading and any other attribute as given', async () => {
    expect(
      await renderedHtml(
        <Img
          src="/media/pong.png"
          srcset={[]}
          width={480}
          height={360}
          placeholder={null}
          alt="Pong"
          loading="eager"
          fetchpriority="high"
          class="cover"
        />,
      ),
    ).toBe(
      '<img src="/media/pong.png" width="480" height="360" alt="Pong" loading="eager" decoding="async" fetchpriority="high" class="cover">',
    )
  })

  test('fetchpriority="high" loads at once: the picture that matters most never waits to be near the screen', async () => {
    expect(
      await renderedHtml(
        <Img
          src="/media/hero.webp"
          width={1280}
          height={720}
          alt="Hero"
          fetchpriority="high"
        />,
      ),
    ).toBe(
      '<img src="/media/hero.webp" width="1280" height="720" alt="Hero" loading="eager" decoding="async" fetchpriority="high">',
    )
  })

  test('loading="lazy" with fetchpriority="high" is an error: one says wait, the other hurry', async () => {
    await expect(
      renderedHtml(
        <Img
          src="/media/hero.webp"
          width={1280}
          height={720}
          alt="Hero"
          loading="lazy"
          fetchpriority="high"
        />,
      ),
    ).rejects.toThrow(
      'omino: <Img loading="lazy" fetchpriority="high"> asks to wait and to hurry at once. Leave out loading (high priority loads at once), or the priority',
    )
  })

  test('alt is required: an image without words for it is said so with alt=""', () => {
    // @ts-expect-error alt is required, '' for a decorative image
    void (<Img src="/a.png" width={1} height={1} />)
  })
})
