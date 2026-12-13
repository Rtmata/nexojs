import { describe, expect, test } from 'bun:test'
import { notFound } from '../http/not-found'
import { route } from './route'
import { boat } from './router'
import type { Handler } from './types'

const ok: Handler = () => new Response('ok')

describe('boat', () => {
  test('finds a route and its params', () => {
    const router = boat().get('/consola/:id', ok)
    const found = router.match('GET', '/consola/nes')

    expect(found?.route.pattern.path).toBe('/consola/:id')
    expect(found?.params).toEqual({ id: 'nes' })
  })

  test('matches by method', () => {
    const router = boat().post('/favoritos', ok)

    expect(router.match('POST', '/favoritos')).not.toBeNull()
    expect(router.match('GET', '/favoritos')).toBeNull()
  })

  test('the most specific route wins, whatever the order', () => {
    const router = boat()
      .get('/consola/*', ok)
      .get('/consola/:id', ok)
      .get('/consola/nes', ok)

    expect(router.match('GET', '/consola/nes')?.route.pattern.path).toBe(
      '/consola/nes',
    )
    expect(router.match('GET', '/consola/snes')?.route.pattern.path).toBe(
      '/consola/:id',
    )
    expect(
      router.match('GET', '/consola/snes/juegos')?.route.pattern.path,
    ).toBe('/consola/*')
  })

  test('throws when two routes match exactly the same URLs', () => {
    const router = boat().get('/consola/:id', ok)

    expect(() => router.get('/consola/:slug', ok)).toThrow(
      'match exactly the same URLs',
    )
  })

  test('the same shape is fine for different methods', () => {
    expect(() =>
      boat().get('/favoritos/:id', ok).delete('/favoritos/:id', ok),
    ).not.toThrow()
  })

  test('lists the allowed methods for a path', () => {
    const router = boat().get('/favoritos/:id', ok).delete('/favoritos/:id', ok)

    expect(router.allowed('/favoritos/1').sort()).toEqual(['DELETE', 'GET'])
    expect(router.allowed('/nada')).toEqual([])
  })

  test('has default 404 and 500 handlers that can be replaced', async () => {
    const router = boat()
    const ctx = {
      request: new Request('http://x/'),
      url: new URL('http://x/'),
      params: {},
      link: router.href,
      asset: (path: string) => path,
      preloads: () => [],
    }

    expect((await router.notFoundHandler(ctx)).status).toBe(404)
    expect((await router.errorHandler({ ...ctx, error: 'boom' })).status).toBe(
      500,
    )

    const lost: Handler = () => new Response('lost', { status: 404 })
    router.notFound(lost)
    expect(router.notFoundHandler).toBe(lost)
  })
})

describe('specificity, encoded URLs, links and redirects', () => {
  // Takes any context, so it fits routes of any language list.
  const fine = () => new Response('ok')

  test('an exact path beats a wildcard that would capture nothing', () => {
    const router = boat().get('/covers/*', ok).get('/covers', ok)

    expect(router.match('GET', '/covers')?.route.pattern.path).toBe('/covers')
    expect(router.match('GET', '/covers/a/b')?.params).toEqual({ '*': 'a/b' })
  })

  test("a wildcard doesn't match an encoded slash", () => {
    const router = boat().get('/old/*', ok)

    expect(router.match('GET', '/old/a%2F..%2F..%2Fetc')).toBeNull()
  })

  test('static segments compare decoded, and links encode them once', () => {
    const router = boat().get(route('cafe', '/caf%C3%A9'), ok)

    expect(router.match('GET', '/caf%C3%A9')).not.toBeNull()
    expect(router.href('cafe')).toBe('/caf%C3%A9')
  })

  test('a route without a handler or a path fails at registration', () => {
    expect(() => (boat().get as any)('/x')).toThrow('needs a handler')
    expect(() => (boat().get as any)('about', ok)).toThrow(
      'a route is a path starting with "/" or a route()',
    )
  })

  test('a link to an unknown name says how to register it, the route() way', () => {
    expect(() => boat().href('about')).toThrow(
      `boat: there is no route named "about". Register it, e.g. router.get(route('about', '/path'), handler)`,
    )
  })

  test('a link in an unknown language fails, even to a single-path route', () => {
    const router = boat({ languages: ['en', 'es'] }).get(
      route('about', '/about'),
      fine,
    )

    expect(router.href('about', undefined, 'es')).toBe('/about')
    expect(() => router.href('about', undefined, 'zz' as any)).toThrow(
      '"zz" is not one of the languages ("en", "es")',
    )
  })

  test('linkFor falls back like a route does', () => {
    const router = boat({ languages: ['en', 'es'] }).get(
      route('credits', { en: '/credits' }),
      fine,
      { only: ['en'] },
    )

    expect(router.linkFor('es')('credits')).toBe('/credits')
  })

  test('a chain of rules asks each one to place a shared path', () => {
    const router = boat({
      languages: ['en', 'es'],
      langFrom: ['subdomain', { query: 'lang' }],
    }).get(route('arcade', { en: '/arcade', es: '/arcade' }), fine)
    const url = new URL('http://www.example.com/arcade')

    expect(router.alternates({ url, lang: 'en' })).toEqual({
      en: '/arcade?lang=en',
      es: '/arcade?lang=es',
    })
  })

  test('a language read from the URL must be the very tag', () => {
    const router = boat({ languages: ['es', 'en'], langFrom: 'prefix' })
    const at = (path: string) => new Request(`http://x${path}`)

    expect(router.langOf(at('/es/a'))).toBe('es')
    expect(router.langOf(at('/es-tienda/a'))).toBeUndefined()
  })

  test('a link takes a declared language in any case', () => {
    const router = boat({ languages: ['es-MX', 'en'] }).get(
      route('home', { 'es-MX': '/', en: '/en' }),
      fine,
    )

    expect(router.href('home', undefined, 'es-mx' as any)).toBe('/')
  })

  test('static text never reads as a param or a wildcard', () => {
    const router = boat()
      .get('/%3A', fine)
      .get('/:id', fine)
      .get('/a/%2A', fine)

    expect(() => router.get('/a/*', fine)).not.toThrow()
    expect(router.match('GET', '/%3A')?.route.pattern.path).toBe('/%3A')
  })

  test('alternates keep the languages that have a path of their own', () => {
    const router = boat({
      languages: ['en', 'es', 'fr'],
      langFrom: { cookie: 'lang' },
    }).get(
      route('arcade', { en: '/arcade', es: '/arcade', fr: '/fr/arcade' }),
      fine,
    )
    const url = new URL('http://x/fr/arcade')

    expect(router.alternates({ url, lang: 'fr' })).toEqual({ fr: '/fr/arcade' })
  })

  test('a redirect to itself fails at registration', () => {
    expect(() => boat().redirect('/a', '/a')).toThrow('back to the same URL')
    expect(() => boat().redirect('/old/:id', '/old/:id')).toThrow(
      'back to the same URL',
    )
  })

  test('a redirect needs a GET route at its target', () => {
    const router = boat()
      .post(route('save', '/save'), fine)
      .redirect('/old', route('save', '/save'))

    expect(() => router.check()).toThrow('no GET route has that name')
  })

  test('links to a route() check the params of the language asked', () => {
    const page = route('c', { en: '/en/c/:id', es: '/es/c/:slug' })
    // @ts-expect-error 'es' takes :slug, not :id
    expect(() => page.href({ id: '1' }, 'es')).toThrow()
    expect(page.href({ slug: 'uno' }, 'es')).toBe('/es/c/uno')
  })
})

describe('redirects language by language, and paths no URL can match', () => {
  const fine = () => new Response('ok')

  test('a redirect to its own route loops, even before the route is registered', () => {
    const legacy = route('legacy', { en: '/en/legacy', es: '/es/legado' })
    expect(() =>
      boat({ languages: ['en', 'es'] }).redirect(legacy, legacy),
    ).toThrow('back to the same URL')
  })

  test('paths that match the same URLs loop, also in one language only', () => {
    expect(() => boat().redirect('/old/', '/old')).toThrow(
      'back to the same URL',
    )
    expect(() =>
      boat({ languages: ['en', 'es'] }).redirect(
        route('old', { en: '/en/old', es: '/es/viejo' }),
        '/en/old',
      ),
    ).toThrow('back to the same URL')
  })

  test('each language fills the target path of its own language', () => {
    const c = route('c', { en: '/en/c/:id', es: '/es/c/:slug' })
    const router = boat({ languages: ['en', 'es'] }).get(c, fine)
    expect(() =>
      router.redirect(
        route('old', { en: '/en/old/:id', es: '/es/viejo/:slug' }),
        c,
      ),
    ).not.toThrow()
  })

  test('a fixed target is written as a valid Location', async () => {
    const router = boat().redirect('/a', '/漢字')
    const found = router.match('GET', '/a')!
    const response = await found.route.handler({ params: {} } as any)
    expect(response.headers.get('location')).toBe('/%E6%BC%A2%E5%AD%97')
  })

  test('dot segments and encoded separators are refused in route paths', () => {
    expect(() => boat().get('/a/../b', fine)).toThrow('which browsers collapse')
    expect(() => boat().get('/files/a%2Fb', fine)).toThrow(
      'which no URL can match',
    )
  })

  test('language keys may be spelled any way', () => {
    const router = boat({ languages: ['es-MX', 'en'] }).get(
      route('p', { 'es-mx': '/es/p', en: '/en/p' }),
      fine,
    )
    expect(router.href('p', undefined, 'ES_MX' as any)).toBe('/es/p')
  })

  test('the prefix is read decoded, as routes read it; a cookie is decoded', () => {
    const router = boat({ languages: ['es', 'en'], langFrom: 'prefix' })
    expect(router.langOf(new Request('http://x/%65s/a'))).toBe('es')
    const byCookie = boat({
      languages: ['es-MX', 'en'],
      langFrom: { cookie: 'lang' },
    })
    const request = new Request('http://x/', {
      headers: { cookie: 'lang=es%2DMX' },
    })
    expect(byCookie.langOf(request)).toBe('es-MX')
  })
})

describe('notFound() from a loader', () => {
  test('the router answers with its notFound handler', async () => {
    const router = boat()
      .get('/book/:id', {
        load: () => notFound(),
        page: () => new Response('never'),
      })
      .notFound(() => new Response('no such book', { status: 404 }))
    const match = router.match('GET', '/book/9')!
    const response = await match.route.handler({
      request: new Request('http://x/book/9'),
      url: new URL('http://x/book/9'),
      params: match.params,
    } as any)
    expect(response.status).toBe(404)
    expect(await response.text()).toBe('no such book')
  })
})

describe('a page route without load', () => {
  test('{ page, prerender } answers with page(ctx): with nothing loaded, the context is its one argument', async () => {
    const router = boat().get('/about', {
      page: (ctx) => new Response(`about ${ctx.url.pathname}`),
      prerender: true,
    })
    const match = router.match('GET', '/about')!
    const response = await match.route.handler({
      request: new Request('http://x/about'),
      url: new URL('http://x/about'),
      params: match.params,
    } as any)
    expect(await response.text()).toBe('about /about')
  })

  test('the shape follows load: page(data, ctx) with it, page(ctx) without', () => {
    // @ts-expect-error without load, page takes the context alone: there is no data to give it
    boat().get('/about', {
      page: (data: string, ctx: unknown) => new Response(data),
    })
    boat().get('/about', {
      load: () => 'about',
      page: (data, ctx) => new Response(`${data.toUpperCase()} ${ctx.url}`),
    })
  })
})

describe("routes under /_nexo/, Nexo's own", () => {
  const owned = (path: string) =>
    `boat: route "${path}" is under "/_nexo/", which is Nexo's own; give the route another path`

  test('throw where they are registered, for every method', () => {
    expect(() => boat().get('/_nexo/app.js', ok)).toThrow(
      owned('/_nexo/app.js'),
    )
    expect(() => boat().post('/_nexo/terminal/:name', ok)).toThrow(
      owned('/_nexo/terminal/:name'),
    )
    expect(() => boat().delete('/_nexo', ok)).toThrow(owned('/_nexo'))
    expect(() => boat().get('/_nexo/*', ok)).toThrow(owned('/_nexo/*'))
  })

  test('a redirect from there throws too', () => {
    expect(() => boat().redirect('/_nexo/old', '/new')).toThrow(
      owned('/_nexo/old'),
    )
  })

  test('one language under /_nexo/ throws, and leaves nothing behind', () => {
    const router = boat({ languages: ['en', 'es'] })
    const tools = route('tools', { en: '/tools', es: '/_nexo/herramientas' })
    expect(() => router.get(tools, () => new Response('ok'))).toThrow(
      owned('/_nexo/herramientas'),
    )
    expect(router.routes).toEqual([])
  })

  test('the pattern counts as written: a look-alike, a param or a language prefix is fine', () => {
    const router = boat({ languages: ['en', 'es'], langFrom: 'prefix' })
      .get('/_nexos', () => new Response('ok'))
      .get('/:slug', () => new Response('ok'))
      .get(
        route('tools', { en: '/en/_nexo/tools', es: '/es/_nexo/tools' }),
        () => new Response('ok'),
      )
    expect(router.routes).toHaveLength(4)
  })
})

describe('route() review', () => {
  test('two keys that are the same language, spelled apart, throw', () => {
    expect(() => route('x', { 'es-MX': '/a', es_mx: '/b' })).toThrow(
      'boat: route "x" declares "es-MX" twice (as "es-MX" and "es_mx"). Keep one of them',
    )
  })
})
