import { describe, expect, test } from 'bun:test'
import { route } from './route'
import { boat } from './router'
import { decodedSegments } from '../url/decode'

const page = () => new Response('page')
const ORIGIN = 'https://museo.mx'

describe('prerendered', () => {
  test('a route marked `prerender: true` is listed in every language it has', async () => {
    const about = route('about', { en: '/en/about', es: '/es/acerca' })
    const router = boat({ languages: ['en', 'es'], langFrom: 'prefix' })
      .get(about, { load: () => null, page, prerender: true })
      .get('/search', page)

    const { pages } = await router.prerendered(ORIGIN)

    expect(pages).toEqual([
      { route: 'about', lang: 'en', url: 'https://museo.mx/en/about' },
      { route: 'about', lang: 'es', url: 'https://museo.mx/es/acerca' },
    ])
  })

  test('`prerender: { params }` gives a page for each params, in each language', async () => {
    const game = route('game', { en: '/en/games/:id', es: '/es/juegos/:id' })
    const router = boat({ languages: ['en', 'es'], langFrom: 'prefix' }).get(
      game,
      {
        load: () => null,
        page,
        prerender: { params: async () => [{ id: 'pong' }, { id: 'pac man' }] },
      },
    )

    const { pages } = await router.prerendered(ORIGIN)

    expect(pages.map((p) => p.url)).toEqual([
      'https://museo.mx/en/games/pong',
      'https://museo.mx/en/games/pac%20man',
      'https://museo.mx/es/juegos/pong',
      'https://museo.mx/es/juegos/pac%20man',
    ])
  })

  test('a prerender boat could not list throws where the route is registered', () => {
    const router = boat()
    const load = () => null

    expect(() =>
      router.get('/a', { load, page, prerender: 'yes' as never }),
    ).toThrow('boat: route "/a": prerender takes true or { params }')
    expect(() =>
      router.get('/games/:id', { load, page, prerender: true }),
    ).toThrow(
      'boat: route "/games/:id" has params; give prerender the params of each page: { params: () => [...] }',
    )
    expect(() => router.post('/b', { load, page, prerender: true })).toThrow(
      'boat: route "/b": only GET routes are prerendered',
    )
  })

  test('the not-found page is asked for at a URL in no language and in each language', async () => {
    const router = boat({ languages: ['en', 'es'], langFrom: 'prefix' })

    const { notFound } = await router.prerendered(ORIGIN)

    expect(notFound).toEqual([
      { lang: undefined, url: 'https://museo.mx/404' },
      { lang: 'en', url: 'https://museo.mx/en/404' },
      { lang: 'es', url: 'https://museo.mx/es/404' },
    ])
  })

  test('with the language in the host, each language is listed at its own host', async () => {
    const arcade = route('arcade', { en: '/arcade', es: '/arcade' })
    const router = boat({
      languages: ['en', 'es'],
      langFrom: 'subdomain',
    }).get(arcade, { load: () => null, page, prerender: true })

    const { pages, notFound } = await router.prerendered(ORIGIN)

    expect(pages.map((p) => p.url)).toEqual([
      'https://en.museo.mx/arcade',
      'https://es.museo.mx/arcade',
    ])
    expect(notFound.map((p) => p.url)).toEqual([
      'https://museo.mx/404',
      'https://en.museo.mx/404',
      'https://es.museo.mx/404',
    ])
  })

  test("declared redirects are listed for a static host, each language to its own target, in the router's path syntax", async () => {
    const about = route('about', { en: '/en/about', es: '/es/acerca' })
    const router = boat({ languages: ['en', 'es'], langFrom: 'prefix' })
      .get(about, page)
      .redirect(
        route('old-about', { en: '/en/about-us', es: '/es/nosotros' }),
        about,
      )
      .redirect('/', about, 302)
      .redirect('/old/*', '/en/*', 308)
      .redirect('/café/:id', 'https://elsewhere.mx/x')
      .redirect('/lookup/:id', (ctx) => `/en/${ctx.params.id}`)

    const { redirects } = await router.prerendered(ORIGIN)

    expect(
      redirects.map(({ from, to, status }) => ({ from, to, status })),
    ).toEqual([
      { from: '/en/about-us', to: '/en/about', status: 301 },
      { from: '/es/nosotros', to: '/es/acerca', status: 301 },
      { from: '/', to: '/en/about', status: 302 },
      { from: '/old/*', to: '/en/*', status: 308 },
      { from: '/caf%C3%A9/:id', to: 'https://elsewhere.mx/x', status: 301 },
      { from: '/lookup/:id', to: null, status: 301 },
    ])
  })

  test('a listed redirect takes a path as the router does: a :param, a *, an empty segment, an encoded one', async () => {
    const router = boat()
      .redirect('/old/:id/info', '/')
      .redirect('/covers/*', '/')
      .redirect('/café/:id', '/')
    const { redirects } = await router.prerendered(ORIGIN)
    const paths = [
      '/old/pong/info',
      '/old//info',
      '/covers',
      '/covers/a/b',
      '/covers//a',
      '/caf%C3%A9/pong',
      '/café/pong',
      '/caf%C3%A9',
      '/cafe/pong',
    ]

    for (const path of paths) {
      const segments = decodedSegments(path)!
      const byRouter = router.match('GET', path) !== null
      const byList = redirects.some((redirect) => redirect.matches(segments))
      expect({ path, taken: byList }).toEqual({ path, taken: byRouter })
    }
  })

  test('languages sharing a path the URL cannot tell apart throw', async () => {
    const arcade = route('arcade', { en: '/arcade', es: '/arcade' })
    const router = boat({
      languages: ['en', 'es'],
      langFrom: { cookie: 'lang' },
    }).get(arcade, { load: () => null, page, prerender: true })

    await expect(router.prerendered(ORIGIN)).rejects.toThrow(
      'boat: route "arcade" is prerendered in "en" and "es" at the same URL https://museo.mx/arcade',
    )
  })
})
