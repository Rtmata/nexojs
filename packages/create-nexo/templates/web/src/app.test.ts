import { expect, test } from 'bun:test'
import { server } from './app'

const get = async (path: string) =>
  (await server.fetch(new Request(`http://localhost${path}`))).text()

test('greets the name the form sends, as a whole page', async () => {
  const html = await get('/?name=Ana')
  expect(html).toContain('<form action="/" method="get"')
  expect(html).toContain('value="Ana"')
  expect(html).toContain('Hello, Ana!')
})

test('bridge asks for the greeting alone', async () => {
  const html = await get('/?name=Ana&_segment=greeting')
  expect(html).toContain('data-bridge-segment="greeting"')
  expect(html).toContain('Hello, Ana!')
  expect(html).not.toContain('<form')
})

test('the page names the counter panel for client.ts to connect', async () => {
  const html = await get('/')
  expect(html).toContain('data-panel="counter"')
  expect(html).toContain('data-counter-start="0"')
})
