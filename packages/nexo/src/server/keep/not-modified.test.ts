import { describe, expect, test } from 'bun:test'
import { boat } from '../../shared/boat'
import { keep } from './keep'

const headers = {
  'content-type': 'text/html; charset=utf-8',
  etag: '"v1"',
  'cache-control': 'no-cache',
  vary: 'Accept-Language',
}
const router = boat()
  .get('/page', () => new Response('page', { headers }))
  .post('/page', () => new Response('posted', { headers }))
  .get('/renewed', () => {
    const renewed = new Headers(headers)
    renewed.append('set-cookie', 'session=a1; Path=/')
    renewed.append('set-cookie', 'seen=1; Path=/')
    return new Response('page', { headers: renewed })
  })
const server = keep({ router })

const ask = (ifNoneMatch: string, method = 'GET') =>
  server.fetch(
    new Request('http://museo.test/page', {
      method,
      headers: { 'if-none-match': ifNoneMatch },
    }),
  )

describe('keep answers 304 for an ETag the browser already has', () => {
  test('when If-None-Match names it, by weak comparison: a weak tag, a list, or *', async () => {
    for (const ifNoneMatch of ['W/"v1"', '"v0", "v1"', '*']) {
      const response = await ask(ifNoneMatch)
      expect([ifNoneMatch, response.status]).toEqual([ifNoneMatch, 304])
      expect(await response.text()).toBe('')
      expect(response.headers.get('etag')).toBe('"v1"')
      expect(response.headers.get('cache-control')).toBe('no-cache')
      expect(response.headers.get('vary')).toBe('Accept-Language')
      expect(response.headers.get('content-type')).toBeNull()
    }
    expect((await ask('W/"v1"', 'HEAD')).status).toBe(304)
  })

  test('not when it names another tag, nor for a method that changes something', async () => {
    const other = await ask('"v0"')
    expect(other.status).toBe(200)
    expect(await other.text()).toBe('page')
    const posted = await ask('"v1"', 'POST')
    expect(posted.status).toBe(200)
    expect(await posted.text()).toBe('posted')
  })

  test('keeps every cookie the answer set: a renewed session still reaches the browser', async () => {
    const response = await server.fetch(
      new Request('http://museo.test/renewed', {
        headers: { 'if-none-match': '"v1"' },
      }),
    )
    expect(response.status).toBe(304)
    expect(response.headers.getSetCookie()).toEqual([
      'session=a1; Path=/',
      'seen=1; Path=/',
    ])
  })
})
