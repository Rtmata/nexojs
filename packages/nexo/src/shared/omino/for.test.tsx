import { describe, expect, test } from 'bun:test'
import { For, render } from './index'

describe('For on the server', () => {
  test('lists every item once, as fixed values', async () => {
    const books = {
      get: () => [
        { id: 1, title: 'Dune' },
        { id: 2, title: 'Emma' },
      ],
    }
    const page = (
      <ul>
        <For each={books} key={(book) => book.id}>
          {(book, index) => (
            <li>
              {index.get()}:{book.get().title}
            </li>
          )}
        </For>
      </ul>
    )
    const html = await (await render(page)).text()
    expect(html).toContain('<ul><li>0:Dune</li><li>1:Emma</li></ul>')
  })

  test('lists any iterable, also one with a get() of its own (a Map)', async () => {
    const consoles = new Map([
      ['nes', 'NES'],
      ['md', 'Mega Drive'],
    ])
    const page = (
      <ul>
        <For each={consoles} key={([id]) => id}>
          {(entry) => <li>{entry.get()[1]}</li>}
        </For>
      </ul>
    )
    const html = await (await render(page)).text()
    expect(html).toContain('<ul><li>NES</li><li>Mega Drive</li></ul>')
  })
})
