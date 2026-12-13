import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boat } from '../../shared/boat'
import type { ImageFiles } from '../../shared/http/types'
import { keep } from '../keep/keep'
import { image } from './image'

let folder: string
let photo: string

/** One pixel, as a PNG. */
const PIXEL = Uint8Array.fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
)

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'windmill-image-'))
  photo = join(folder, 'public', 'photos', 'hero.png')
  await mkdir(join(photo, '..'), { recursive: true })
  // a 100×50 picture, made from the pixel
  await writeFile(
    photo,
    await new Bun.Image(PIXEL).resize(100, 50).png().bytes(),
  )
})

afterAll(() => rm(folder, { recursive: true }))

/** What a page's context holds when the file is `photo`. */
const at = (ship?: ImageFiles['ship']): { images: ImageFiles } => ({
  images: {
    fileOf: async (path) => (path === '/photos/hero.png' ? photo : null),
    ship,
  },
})

describe('image', () => {
  test('in a build, makes a WebP at each width, never wider than the picture, under a hashed name the build ships', async () => {
    const shipped = new Map<string, Uint8Array>()
    const ctx = at((url, bytes) => shipped.set(url, bytes))

    const made = await image('/photos/hero.png', {
      widths: [80, 40, 400],
      ctx,
    })

    expect(made.srcset.map((each) => each.width)).toEqual([40, 80, 100])
    for (const { url } of made.srcset) {
      expect(url).toMatch(/^\/_built\/images\/hero-\d+-[0-9a-f]{8}\.webp$/)
      const bytes = shipped.get(url)!
      expect(new TextDecoder().decode(bytes.slice(8, 12))).toBe('WEBP')
    }
    expect(shipped.size).toBe(3)
    expect(made.src).toBe(made.srcset[2]!.url)
    expect([made.width, made.height]).toEqual([100, 50])
    expect(made.placeholder).toStartWith('data:image/png;base64,')
  })

  test('in a build, a picture two pages show with the same widths is made once', async () => {
    let shipped = 0
    const ctx = at(() => shipped++)

    const first = await image('/photos/hero.png', { widths: [40, 80], ctx })
    const second = await image('/photos/hero.png', { widths: [40, 80], ctx })

    expect(second).toEqual(first)
    expect(shipped).toBe(2)
  })

  test('without a build, gives the file as it is: its own URL and its size, no variants', async () => {
    expect(
      await image('/photos/hero.png', { widths: [40], ctx: at() }),
    ).toEqual({
      src: '/photos/hero.png',
      srcset: [],
      width: 100,
      height: 50,
      placeholder: null,
    })
  })

  test('in development keep finds the file in its static folders', async () => {
    const router = boat().get('/', async (ctx) =>
      Response.json(await image('/photos/hero.png', { widths: [40], ctx })),
    )
    const server = keep({ router, static: join(folder, 'public') })

    const made = await (await server.fetch(new Request('http://x/'))).json()

    expect([made.src, made.width, made.height]).toEqual([
      '/photos/hero.png',
      100,
      50,
    ])
  })

  test('a path no folder holds throws, saying what to give', async () => {
    await expect(
      image('/photos/missing.png', { widths: [40], ctx: at() }),
    ).rejects.toThrow(
      'windmill: image: /photos/missing.png is in no static folder',
    )
  })
})
