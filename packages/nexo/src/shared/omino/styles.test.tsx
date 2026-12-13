import { describe, expect, test } from 'bun:test'
import { Component, css, render, type Child } from './index'
import { stylesOf } from './styles'
import type { RenderOptions } from './render'

/** What render() answers, as text without its doctype. */
async function renderedHtml(tree: Child, options?: RenderOptions) {
  const html = await (await render(tree, options)).text()
  return html.replace(/^<!doctype html>/, '')
}

class Card extends Component {
  static styles = [
    css`
      :scope {
        padding: ${1}rem;
      }
      p {
        color: red;
      }
    `,
  ]
  template(): Child {
    return (
      <section>
        <p>{this.props.children}</p>
      </section>
    )
  }
}

class Loud extends Component {
  static styles = ['b { color: red }']
  static encapsulation = 'none' as const
  template(): Child {
    return <b>!</b>
  }
}

class Boxed extends Component {
  static styles = ['p { color: blue }']
  static encapsulation = 'shadow' as const
  template(): Child {
    return (
      <x-box>
        <p>inside</p>
      </x-box>
    )
  }
}

const page = (body: Child) => (
  <html>
    <head>
      <title>t</title>
    </head>
    <body>{body}</body>
  </html>
)

describe('component styles on the server', () => {
  test('the root is marked; the CSS goes once into head, inside @scope', async () => {
    const html = await (
      await render(page([<Card>a</Card>, <Card>b</Card>]))
    ).text()
    const scope = stylesOf(Card)!.own!.name
    expect(html).toContain(`<section data-scope="${scope}"><p>a</p></section>`)
    expect(html.match(/data-scope-for=/g)).toHaveLength(1)
    const sheet = html.slice(html.indexOf('<style'), html.indexOf('</head>'))
    expect(sheet).toStartWith(
      `<style data-scope-for="${scope}">@scope ([data-scope="${scope}"]) to ([data-scope]) {`,
    )
    expect(sheet).toContain('padding: 1rem')
    expect(sheet).toEndWith('}</style>')
  })

  test('without a head (a fragment, a segment) the styles go in front', async () => {
    const html = await renderedHtml(<Card>a</Card>)
    expect(html).toStartWith(
      `<style data-scope-for="${stylesOf(Card)!.own!.name}">`,
    )
  })

  test("encapsulation 'none': global, unmarked", async () => {
    const html = await renderedHtml(page(<Loud />))
    expect(html).toContain('<b>!</b>')
    expect(html).toContain(
      `<style data-scope-for="${stylesOf(Loud)!.own!.name}">b { color: red }</style>`,
    )
  })

  test("encapsulation 'shadow': a declarative shadow root with its styles, nothing in head", async () => {
    const html = await renderedHtml(page(<Boxed />))
    expect(html).toContain(
      '<x-box><template shadowrootmode="open"><style>p { color: blue }</style><p>inside</p></template></x-box>',
    )
    expect(html).not.toContain('data-scope-for')
  })

  test('two classes a build gave one name (minified, both "e") keep a scope each: the scope is named by the CSS', async () => {
    const Red = class e extends Component {
      static styles = ['p { color: red }']
      template(): Child {
        return <p />
      }
    }
    const Green = class e extends Component {
      static styles = ['p { color: green }']
      template(): Child {
        return <p />
      }
    }
    const html = await renderedHtml(page([<Red />, <Green />]))
    const scopes = [...html.matchAll(/<p data-scope="([^"]+)">/g)].map(
      (found) => found[1],
    )
    expect(scopes).toHaveLength(2)
    expect(scopes[0]).not.toBe(scopes[1])
    expect(html.match(/data-scope-for=/g)).toHaveLength(2)
  })

  test('css keeps CSS escapes as written', () => {
    expect(css`
      a::before {
        content: '\201C';
      }
    `).toContain(String.raw`content: '\201C';`)
    expect(css`
      i::before {
        content: '\f101';
      }
    `).toContain(String.raw`content: '\f101';`)
  })

  test('the sheets go into head in the order of the tree, whichever template finishes first', async () => {
    class Slow extends Component {
      static styles = [{ name: 'slow', css: '.slow {}' }]
      async template(): Promise<Child> {
        await new Promise((done) => setTimeout(done, 5))
        return <i />
      }
    }
    class Quick extends Component {
      static styles = [{ name: 'quick', css: '.quick {}' }]
      template(): Child {
        return <b />
      }
    }
    const html = await renderedHtml(page([<Slow />, <Quick />]))
    expect(html.indexOf('data-sheet="slow"')).toBeLessThan(
      html.indexOf('data-sheet="quick"'),
    )
  })

  test('a page-wide sheet goes once, before the components', async () => {
    const sheet = {
      name: 'glyph.recipes(button)',
      css: '.button { color: red }',
    }
    class Buy extends Component {
      static styles = [sheet, 'p { margin: 0 }']
      template(): Child {
        return <p />
      }
    }
    class Plain extends Component {
      static styles = [sheet]
      template(): Child {
        return <b />
      }
    }
    const html = await renderedHtml(page([<Buy />, <Plain />, <Buy />]))
    expect(html.match(/data-sheet=/g)).toHaveLength(1)
    expect(html).toContain(
      `<style data-sheet="glyph.recipes(button)">.button { color: red }</style><style data-scope-for="${stylesOf(Buy)!.own!.name}">`,
    )
    expect(html).toContain('<b></b>') // only sheets: nothing to scope, no mark
  })

  test("render(page, { nonce }) puts the request's nonce on every <style> omino writes, a shadow root's too", async () => {
    class Tokens extends Component {
      static styles = [{ name: 'tokens', css: ':root { --ink: navy }' }]
      template(): Child {
        return <i />
      }
    }
    const html = await (
      await render(page([<Card>a</Card>, <Tokens />, <Boxed />]), {
        nonce: 'r4nd0m',
      })
    ).text()

    expect(html).toContain('<style nonce="r4nd0m" data-sheet="tokens">')
    expect(html).toContain(
      `<style nonce="r4nd0m" data-scope-for="${stylesOf(Card)!.own!.name}">`,
    )
    expect(html).toContain(
      '<template shadowrootmode="open"><style nonce="r4nd0m">',
    )
  })

  test('sheets: one name with two CSS, a non-list, a wrong item, a shadow component', async () => {
    const one = (css: string) =>
      class extends Component {
        static styles = [{ name: 'same', css }]
        template(): Child {
          return <p />
        }
      }
    const [A, B] = [one('a {}'), one('b {}')]
    await expect(renderedHtml(page([<A />, <B />]))).rejects.toThrow(
      'two sheets named "same" have different CSS',
    )
    class Single extends Component {
      static styles = 'p {}' as never
      template(): Child {
        return <p />
      }
    }
    await expect(renderedHtml(<Single />)).rejects.toThrow(
      'Single.styles is a list',
    )
    class Wrong extends Component {
      static styles = [{ name: 'x' }] as never
      template(): Child {
        return <p />
      }
    }
    await expect(renderedHtml(<Wrong />)).rejects.toThrow(
      'each item is CSS text or a sheet with a name and its css',
    )
    class Shadowy extends Component {
      static styles = [{ name: 'x', css: '' }]
      static encapsulation = 'shadow' as const
      template(): Child {
        return <x-y />
      }
    }
    await expect(renderedHtml(<Shadowy />)).rejects.toThrow(
      "Shadowy lists page-wide sheets but has encapsulation 'shadow'",
    )
  })

  test('a root that is another component gets no data-scope: an error, not CSS that matches nothing', async () => {
    class Inner extends Component {
      template(): Child {
        return <p />
      }
    }
    class Outer extends Component {
      static styles = ['p { color: red }']
      template(): Child {
        return <Inner />
      }
    }
    await expect(renderedHtml(<Outer />)).rejects.toThrow(
      "omino: Outer has styles, but its template's root is the component Inner, which gets no data-scope: put the styles on Inner, or wrap the root in an element",
    )
    class Listed extends Component {
      static styles = ['p { color: red }']
      template(): Child {
        return [<p />, <Inner />]
      }
    }
    await expect(renderedHtml(<Listed />)).rejects.toThrow(
      "omino: Listed has styles, but its template's root is the component Inner",
    )
  })

  test('a root that is a hole or the children gets no data-scope either: an error, not CSS that matches nothing', async () => {
    class Toggled extends Component {
      static styles = ['p { color: red }']
      template(): Child {
        return () => <p />
      }
    }
    class Wrapper extends Component {
      static styles = ['p { color: red }']
      template(): Child {
        return this.props.children
      }
    }
    await expect(renderedHtml(<Toggled />)).rejects.toThrow(
      "omino: Toggled has styles, but its template's root is a value that can change, which gets no data-scope: wrap it in an element",
    )
    await expect(
      renderedHtml(
        <Wrapper>
          <p />
        </Wrapper>,
      ),
    ).rejects.toThrow(
      "omino: Wrapper has styles, but its template's root is its children, which get no data-scope: wrap them in an element",
    )
  })

  test('a </style> inside the CSS is an error', async () => {
    class Bad extends Component {
      static styles = ['p {} </style><script>']
      template(): Child {
        return <p />
      }
    }
    await expect(renderedHtml(<Bad />)).rejects.toThrow('</style')
  })
})
