import { describe, expect, test } from 'bun:test'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { boat } from '../../shared/boat'
import { keep } from './keep'

const page = '<p>The museum of video games</p>\n'.repeat(100)
const html = { 'content-type': 'text/html; charset=utf-8' }

const get = (
  server: { fetch(r: Request): Promise<Response> },
  path: string,
  headers: Record<string, string> = {},
  method = 'GET',
) => server.fetch(new Request(`http://museo.test${path}`, { headers, method }))

describe('compressing live answers', () => {
  test('text over 1 KB goes out as br, else gzip, by Accept-Encoding', async () => {
    const router = boat().get(
      '/page',
      () => new Response(page, { headers: { ...html, etag: '"v1"' } }),
    )
    const server = keep({ router })

    const br = await get(server, '/page', { 'accept-encoding': 'gzip, br' })
    expect(br.headers.get('content-encoding')).toBe('br')
    expect(br.headers.get('vary')).toBe('Accept-Encoding')
    expect(br.headers.get('etag')).toBe('W/"v1"') // other bytes, same content: the tag can only be weak
    const bytes = new Uint8Array(await br.arrayBuffer())
    expect(brotliDecompressSync(bytes).toString()).toBe(page)

    const gzip = await get(server, '/page', { 'accept-encoding': 'gzip' })
    expect(gzip.headers.get('content-encoding')).toBe('gzip')
    const zipped = new Uint8Array(await gzip.arrayBuffer())
    expect(gunzipSync(zipped).toString()).toBe(page)

    const plain = await get(server, '/page')
    expect(plain.headers.get('content-encoding')).toBeNull()
    expect(await plain.text()).toBe(page)
  })

  test('leaves alone what must not be compressed', async () => {
    const answers: Record<string, () => Response> = {
      '/small': () =>
        new Response('ok', { headers: { ...html, 'content-length': '2' } }),
      '/image': () =>
        new Response(page, { headers: { 'content-type': 'image/png' } }),
      '/encoded': () =>
        new Response(page, { headers: { ...html, 'content-encoding': 'br' } }),
      '/part': () => new Response(page, { status: 206, headers: html }),
      '/events': () =>
        new Response(page, {
          headers: { 'content-type': 'text/event-stream' },
        }),
      '/empty': () => new Response(null, { status: 204 }),
      '/same': () => new Response(null, { status: 304, headers: html }),
    }
    const router = boat()
    for (const [path, answer] of Object.entries(answers))
      router.get(path as `/${string}`, answer)
    router.get('/page', () => new Response(page, { headers: html }))
    const server = keep({ router })
    const br = { 'accept-encoding': 'br' }
    for (const path of Object.keys(answers)) {
      const response = await get(server, path, br)
      const encoding = response.headers.get('content-encoding')
      expect([path, encoding]).toEqual([
        path,
        path === '/encoded' ? 'br' : null,
      ])
    }
    const head = await get(server, '/page', br, 'HEAD')
    expect(head.headers.get('content-encoding')).toBeNull()
  })
})
