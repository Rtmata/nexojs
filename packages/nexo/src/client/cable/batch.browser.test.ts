/** cable's batches in real engines: draw calls counted, pixels read back. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from './gl.fixture'

const entry = new URL('./batch.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string, arg?: unknown) =>
  page.evaluate(
    ([name, arg]) => (window as any).batchTest[name as string](arg),
    [name, arg] as const,
  )

/** Pixels at least a fifth of the way between black and white: blended, not a texel's own colour. */
const blended = (row: number[]) =>
  row.flatMap((red, x) => (red >= 51 && red <= 204 ? [x] : []))
const touching = (xs: number[]) => xs.some((x, i) => xs[i + 1] === x + 1)

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`batches in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent(
        '<!doctype html><title>batch</title><body style="margin:0">',
      )
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test('a thousand quads of one texture are one draw call, placed with y down', async () => {
      expect(await play(page, 'oneCall')).toEqual({
        calls: 1,
        inside: [255, 0, 0, 255],
        outside: [0, 0, 0, 255],
      })
    })

    test('one texture more than the units: two draw calls', async () => {
      expect((await play(page, 'manyTextures')).calls).toBe(2)
    })

    test('a full batch draws by itself', async () => {
      expect(await play(page, 'overflow')).toBe(3)
    })

    test('each quad keeps its texture, its part of it, and its tint', async () => {
      expect(await play(page, 'looks')).toEqual({
        blueHalf: [0, 0, 255, 255],
        tintedGreen: [0, 255, 0, 255],
      })
    })

    test('each corner of a quad reads its own point of the texture: a quarter turn shows the picture turned', async () => {
      expect(await play(page, 'cornersRead')).toEqual([
        [0, 255, 0, 255],
        [255, 255, 255, 255],
        [255, 0, 0, 255],
        [0, 0, 255, 255],
      ])
    })

    test('a batch takes its own fragment shader, and uniforms in its draw options', async () => {
      const [r, g, b, a] = await play(page, 'ownFragment')
      expect([r, g, b].every((c: number) => Math.abs(c - 128) <= 1)).toBe(true)
      expect(a).toBe(255)
    })

    test('a fragment of its own that reads no texture draws its tint', async () => {
      expect(await play(page, 'texturelessFragment')).toEqual({
        said: 'nothing',
        drawn: [255, 0, 0, 255],
      })
    })

    test('the draw a full batch makes by itself goes where its draw options say: its target, blend and stencil', async () => {
      expect(await play(page, 'drawnWhereTold')).toEqual({
        top: ['0 51 255 255'], // added over green, inside the mask
        bottom: ['0 51 0 255'], // outside the mask: as cleared
        canvas: ['51 51 51 255'], // nothing drawn here
      })
    })

    test('a capacity that is not a whole number of 1 or more throws, saying so', async () => {
      const said = (call: string, capacity: number) =>
        `cable: ${call}: capacity is ${capacity}; it's how many quads it holds, a whole number of 1 or more`
      expect(await play(page, 'capacityMistakes')).toEqual({
        zero: said('batch', 0),
        fraction: said('batch', 1.5),
        smoothZero: said('smoothBatch', 0),
      })
    })

    test('triangles given fewer uvs than points throw, saying so', async () => {
      expect(await play(page, 'shortUvs')).toBe(
        'cable: addTriangles got 4 uv numbers for 3 points; one [u, v] a point',
      )
    })

    test('a smooth shape with more indices than a smooth batch holds throws, saying to record it', async () => {
      expect(await play(page, 'smoothIndicesMistake')).toBe(
        'cable: addSmooth: a shape of 3 vertices and 9 indices is larger than this batch (4 vertices, 6 indices); record it with recordSmooth instead',
      )
    })

    test("a batch's own fragment that no longer compiles once the context is back says so on every flush, not only the first", async () => {
      const flushes: string[] = await play(page, 'brokenFragmentAfterLoss')
      for (const message of flushes)
        expect(message).toContain('gl_FragColor becomes an out vec4')
    })

    test('sharp at a whole scale is nearest', async () => {
      for (const scale of [1, 2, 3]) {
        const sharp: number[] = await play(page, 'stripe', [scale, 'sharp'])
        const nearest = await play(page, 'stripe', [scale, 'nearest'])
        expect(sharp.every((red, x) => Math.abs(red - nearest[x]) <= 2)).toBe(
          true,
        )
      }
    })

    test('sharp at 2.5×: at most one blended pixel per texel edge, where linear blends two side by side', async () => {
      const sharp = blended(await play(page, 'stripe', [2.5, 'sharp']))
      const linear = blended(await play(page, 'stripe', [2.5, 'linear']))
      expect(sharp.length).toBeLessThanOrEqual(3) // three edges between four texels
      expect(touching(sharp)).toBe(false)
      expect(touching(linear)).toBe(true)
      expect(linear.length).toBeGreaterThan(sharp.length)
    })

    test('quads and triangles recorded, then replayed under a matrix and a tint, draw the same pixels as batched where they land', async () => {
      const { differ, painted } = await play(page, 'recordedAsBatched')
      expect(painted).toBeGreaterThan(100)
      expect(differ).toBe(0)
    })

    test('a recording starts another draw call for a 17th texture and past 16 384 quads; each replay draws them all', async () => {
      expect(await play(page, 'recordedCalls')).toEqual({
        byTextures: 2,
        bySize: 4,
        recorded: [2, 2],
      })
    })

    test('a recording rerecorded keeps its vertex array and buffers: what fits is written over them (bufferSubData), what is larger takes larger ones of its size, and pixels show the new shape', async () => {
      const black = [0, 0, 0, 255]
      expect(await play(page, 'rerecorded')).toEqual({
        first: { bufferData: 2, bufferSubData: 2 },
        fewer: { bufferData: 0, bufferSubData: 2 },
        more: { bufferData: 2, bufferSubData: 2 },
        fewMore: { bufferData: 2, bufferSubData: 2 },
        sameObjects: true,
        afterFewer: { old: black, now: [0, 0, 255, 255] },
        afterMore: [
          [0, 255, 0, 255],
          [0, 255, 0, 255],
        ],
      })
    })

    test('a recording sealed empty and rerecorded grows to hold what is added after', async () => {
      const blue = [0, 0, 255, 255]
      expect(await play(page, 'rerecordedFromEmpty')).toEqual([
        blue,
        blue,
        [0, 0, 0, 255],
      ])
    })

    test('a recording refuses additions once sealed, a second seal, a replay before its seal, and a rerecord or a replay once freed', async () => {
      expect(await play(page, 'recordedMistakes')).toEqual({
        notSealed: "cable: replay: this recording isn't sealed; seal it first",
        added:
          'cable: this recording is sealed; rerecord it, or record another one, for other triangles',
        twice:
          'cable: this recording is sealed; rerecord it, or record another one, for other triangles',
        rerecordOpen:
          "cable: rerecord: this recording isn't sealed; record into it as it is, or seal it first",
        rerecordFreed:
          'cable: rerecord: this recording was freed when its signal aborted; make another with recording()',
        replayFreed:
          'cable: this was freed when its signal aborted, and something still draws with it; take the nodes that use it out of the scene, or make it again (load the texture again)',
      })
    })

    test('a texture freed by its signal while a batch and a recording still hold it: the flush and the replay throw, saying so; the batch is emptied, and draws what is added after', async () => {
      const freed =
        'cable: this was freed when its signal aborted, and something still draws with it; take the nodes that use it out of the scene, or make it again (load the texture again)'
      expect(await play(page, 'drawnFreed')).toEqual({
        flush: freed,
        replay: freed,
        again: 'nothing',
        drawn: [0, 255, 0, 255],
      })
    })

    test("recordings share their gpu's program and white pixel, kept on the gpu, made on its first recording; another gpu's are its own", async () => {
      expect(await play(page, 'recordingParts')).toEqual({
        before: null,
        onGpu: true,
        shared: true,
        apart: true,
      })
    })

    test('a recording replayed on another gpu throws, saying so', async () => {
      expect(await play(page, 'recordedElsewhere')).toBe(
        "cable: replay: this recording was made on another gpu, whose buffers this one can't read; replay it there, or record it on this one",
      )
    })

    test('a recording draws nothing while the context is lost, throws once it is back, replayed or rerecorded, saying which call makes another, and a new one draws', async () => {
      expect(await play(page, 'recordedLost')).toEqual({
        whileLost: 'nothing',
        after:
          'cable: this recording was made before the context was lost, and it keeps no copy to make again; make another with recording()',
        rerecorded:
          'cable: rerecord: this recording was made before the context was lost, and its buffers went with it; make another with recording()',
        smoothAfter:
          'cable: this smooth recording was made before the context was lost, and it keeps no copy to make again; make another with recordSmooth()',
        drawn: [255, 0, 0, 255],
      })
    })

    for (const spread of ['clamp', 'repeat', 'mirror'])
      test(`a linear gradient reads its strip at each pixel's t, ${spread} past its ends`, async () => {
        const row: { drawn: number[]; expected: number[] }[] = await play(
          page,
          'linearGradient',
          spread,
        )
        for (const { drawn, expected } of row)
          drawn.forEach((c, i) =>
            expect(Math.abs(c - expected[i]!)).toBeLessThanOrEqual(2),
          )
      })

    for (const [what, circles] of [
      ['one centre', [16, 16, 2, 16, 16, 14]],
      ['the start circle inside the end one, apart', [12, 14, 3, 16, 16, 12]],
      [
        'the start circle touching the end one from inside',
        [6, 16, 0, 16, 16, 10],
      ],
      ['a cone, the start circle outside the end one', [4, 16, 6, 22, 16, 3]],
      ['a cone, the start circle larger', [16, 16, 12, 20, 16, 4]],
    ] as const)
      test(`a radial gradient, ${what}: each pixel at Canvas 2D's t, and nothing where it paints none`, async () => {
        const pixels: { drawn: number[]; expected: number[] }[] = await play(
          page,
          'radialGradient',
          circles,
        )
        const off = pixels.filter(({ drawn, expected }) =>
          drawn.some((c, i) => Math.abs(c - expected[i]!) > 3),
        )
        expect(off).toEqual([])
      })

    test('a texture read as a picture and as a gradient takes two units; radii equal as the GPU reads them share one; another spread takes another', async () => {
      expect(await play(page, 'gradientUnits')).toBe(3)
    })

    test('a radial gradient recorded and replayed draws what it draws batched', async () => {
      const { differ, colours } = await play(page, 'recordedGradient')
      expect(colours).toBeGreaterThan(10)
      expect(differ).toBe(0)
    })

    test("a radial gradient's r0 below 0 throws, saying so", async () => {
      expect(await play(page, 'gradientMistake')).toBe(
        "cable: addTriangles: a radial gradient's r0 is -1 and its dr 1; r0 is a radius, 0 or more, and dr a number",
      )
    })

    test('4 000 quads in four textures are one draw call', async () => {
      expect(await play(page, 'picture')).toBe(1)
      const picture = process.env.BATCH_PICTURE // a path, to look at the picture
      if (picture && name === 'chromium')
        await page.locator('canvas').last().screenshot({ path: picture }) // the canvas alone
    })
  })
}
