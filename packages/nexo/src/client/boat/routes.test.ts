import { describe, expect, test } from 'bun:test'
import { route } from '../../shared/boat/route'
import { routes } from './routes'

const page = { page: () => null }

describe('client routes', () => {
  test('two paths for the same URLs throw at once, as on the server', () => {
    expect(() =>
      routes().get('/book/:id', page).get('/book/:slug', page),
    ).toThrow(
      'boat: "/book/:slug" and "/book/:id" match exactly the same URLs. Change one of the paths',
    )
  })

  test('the most specific still wins among paths that differ', () => {
    const { match } = routes().get('/book/:id', page).get('/book/new', page)
    expect(match(new URL('http://x/book/new'))?.params).toEqual({})
    expect(match(new URL('http://x/book/7'))?.params).toEqual({ id: '7' })
  })

  test('a route() is registered by its path, as on the server', () => {
    const book = route('book', '/book/:id')
    const { match } = routes().get(book, page)
    expect(match(new URL('http://x/book/7'))?.params).toEqual({ id: '7' })
  })
})

describe('client route types', () => {
  test("page's data is what load returns, so a misspelled field doesn't compile, however load is written", () => {
    const getBook = async (id: string) => ({ title: `Dune ${id}` })
    const { match } = routes()
      .get('/book/:id', {
        load: ({ params }) => getBook(params.id),
        // @ts-expect-error: `titel` isn't in what load returns
        page: (book, ctx) => book.titel + ctx.params.id,
      })
      .get('/', { page: () => null })
    expect(match(new URL('http://x/book/1'))?.params).toEqual({ id: '1' })
  })
})
