import { expect, test } from 'bun:test'
import { server } from './app'

test('the home page is written at build time', async () => {
  const { pages } = await server.setup.router.prerendered!('http://localhost')
  const paths = pages.map((page) => new URL(page.url).pathname)
  expect(paths).toEqual(['/'])
})

test('the page names the counter panel for client.ts to connect', async () => {
  const response = await server.fetch(new Request('http://localhost/'))
  const html = await response.text()
  expect(html).toContain('data-panel="counter"')
  expect(html).toContain('data-counter-start="0"')
})
