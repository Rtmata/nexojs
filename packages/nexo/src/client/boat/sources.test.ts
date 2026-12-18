import { afterEach, describe, expect, test } from 'bun:test'
import { fromHash, hashUrl } from './sources'

describe('hashUrl reads its route', () => {
  test("on a scheme with no origin (tauri://), keeping the page's scheme and host", () => {
    expect(fromHash('tauri://localhost/#/book/3?p=2#notes').href).toBe(
      'tauri://localhost/book/3?p=2#notes',
    )
  })
})

describe('hashUrl leaves', () => {
  const realLocation = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const realReportError = globalThis.reportError
  afterEach(() => {
    if (realLocation)
      Object.defineProperty(globalThis, 'location', realLocation)
    else delete (globalThis as { location?: unknown }).location
    globalThis.reportError = realReportError
  })

  /** A page at `href`, as far as hashUrl reads it: where it goes, and what it reports. */
  function pageAt(href: string) {
    const went: string[] = []
    const reported: string[] = []
    const location = {
      href,
      protocol: new URL(href).protocol,
      assign: (url: string) => went.push(`assign ${url}`),
      replace: (url: string) => went.push(`replace ${url}`),
    }
    Object.defineProperty(globalThis, 'location', {
      value: location,
      configurable: true,
    })
    globalThis.reportError = (error) => reported.push(String(error))
    return { went, reported }
  }

  test('on http, for its own origin: the server answers, as without JavaScript', () => {
    const { went, reported } = pageAt('https://museo.mx/#/book/9')
    hashUrl().leave!(new URL('https://museo.mx/book/9'), { replace: true })
    expect(went).toEqual(['replace https://museo.mx/book/9'])
    expect(reported).toEqual([])
  })

  for (const href of [
    'tauri://localhost/index.html#/book/9',
    'file:///app/index.html#/book/9',
  ])
    test(`on ${new URL(href).protocol}, for its own place: no server answers, so the page stays and it is reported`, () => {
      const { went, reported } = pageAt(href)
      const page = new URL(href)
      const route = new URL('/book/9', page)
      hashUrl().leave!(route, { replace: true })
      expect(went).toEqual([])
      expect(reported).toHaveLength(1)
      expect(reported[0]).toContain(route.href)
    })

  test('for another site, from any scheme: it goes', () => {
    const { went } = pageAt('tauri://localhost/index.html#/book/9')
    hashUrl().leave!(new URL('https://other.example/x'))
    expect(went).toEqual(['assign https://other.example/x'])
  })
})
