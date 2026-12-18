/** cable in real engines: what it draws is read back as pixels, against values written here. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Browser, Page } from 'playwright'
import { glEngines } from './gl.fixture'

const entry = new URL('./cable.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const play = (page: Page, name: string) =>
  page.evaluate((name) => (window as any).cableTest[name](), name)

const ES100_HINT =
  'cable compiles GLSL ES 3.00, and this shader uses GLSL ES 1.00 words: texture2D becomes texture; gl_FragColor becomes an out vec4 of its own, such as finalColor; varying becomes in (out in a vertex shader)'

test('cable keeps nothing per context in module scope: every table lives on its gpu', async () => {
  const tables = /^(export )?(const|let|var) \w+ = new (Weak)?Map\b/
  const files = new Bun.Glob('*.ts').scan(import.meta.dir)
  const found: string[] = []
  for await (const file of files) {
    if (file.includes('.test.') || file.includes('.fixture.')) continue
    const source = await Bun.file(`${import.meta.dir}/${file}`).text()
    for (const line of source.split('\n'))
      if (tables.test(line)) found.push(`${file}: ${line}`)
  }
  expect(found).toEqual([])
})

for (const [name, launch, skip] of glEngines) {
  // Launched outside any hook or test: when a test times out,
  // bun kills every process they started.
  let browser: Browser
  if (!skip) browser = await launch()
  describe.skipIf(skip)(`cable in ${name}`, () => {
    let page: Page

    beforeAll(async () => {
      page = await browser.newPage()
      await page.setContent('<!doctype html><title>cable</title>')
      await page.addScriptTag({ content: code })
    })
    afterAll(async () => {
      await browser?.close()
    })

    test("two gpus share nothing: all a gpu keeps for its context is one field of it, with its own pass programs, pass square, textures' sources, remakes and restores; a pass draws the same after a restore", async () => {
      const read = await play(page, 'twoGpus')
      expect(read).toEqual({
        fields: ['gl', 'surface', 'signal', 'kept'],
        apart: { programs: true, quads: true, sources: true, remakes: true },
        restores: [1, 0],
        drawnA: [255, 255, 0, 255],
        afterA: [255, 255, 0, 255],
        afterB: [255, 255, 0, 255],
      })
    })

    test('clear fills the surface with one colour', async () => {
      expect(await play(page, 'cleared')).toEqual([255, 0, 0, 255])
    })

    test('a texture or framebuffer larger than the GPU allows throws, saying the most it takes; nothing is made', async () => {
      const got = await play(page, 'tooLarge')
      expect(got.wide).toBe(
        `cable: a texture of ${got.most + 1}×1 pixels is larger than this GPU allows (${got.most} on a side); make it smaller, or split it`,
      )
      expect(got.tall).toBe(
        `cable: a texture of 1×${got.most + 1} pixels is larger than this GPU allows (${got.most} on a side); make it smaller, or split it`,
      )
      expect(got).toMatchObject({ edge: 'no error', made: 1, glError: 0 }) // only the one at the edge was made
    })

    test('clear takes any colour, and premultiplies it itself', async () => {
      const sky = [0x10, 0x99, 0xbb, 255]
      const read = await play(page, 'clearedAnyColor')
      expect(read).toMatchObject({ css: sky, number: sky, threeNumbers: sky })
      const [r, g, b, a] = read.halfRed
      expect(Math.abs(r - 128)).toBeLessThanOrEqual(1)
      expect([g, b, Math.abs(a - 128) <= 1]).toEqual([0, 0, true])
      expect(read.notAColor).toContain('cable: "not a colour" is not a colour')
    })

    test('render draws with a program, an attribute and a uniform', async () => {
      expect(await play(page, 'solid')).toEqual([0, 0, 255, 255])
    })

    test('render draws by indices, from shaders written without #version (it adds it and the precision, as a pass does), mixes by blend, and turns off the arrays it turned on', async () => {
      const { indexed, added, left, tooFew } = await play(
        page,
        'indexedAndHeaderless',
      )
      expect(indexed).toEqual([0, 0, 255, 255])
      expect(added).toEqual([0, 255, 255, 255])
      expect(left).toBe(false)
      expect(tooFew).toContain('render reads 9 indices; the indices hold 6')
    })

    test('render draws instances, by vertices and by indices, an instance attribute read once per copy; upload sends new data into a buffer; the divisor goes back to 0 after', async () => {
      expect(await play(page, 'instanced')).toEqual({
        drawn: [255, 0, 255, 0],
        uploaded: [0, 255, 0, 255],
        divisor: 0,
      })
    })

    test('a #version after anything else throws, saying it must be the first line', async () => {
      expect(await play(page, 'lateVersion')).toContain(
        "#version must be the shader's first line",
      )
    })

    test("a nearest texture keeps pixel art's edge hard", async () => {
      expect(await play(page, 'sharp')).toEqual([0, 0, 255, 255])
    })

    test("a texture keeps its resolution, 1 by default and a framebuffer's; one not above 0 throws", async () => {
      const refused = (n: number) =>
        `cable: a texture's resolution is ${n}; it's how many of its pixels make one scene pixel, a number above 0 (1 by default)`
      expect(await play(page, 'resolutions')).toEqual({
        made: 1,
        half: 0.5,
        framebuffer: 1,
        refused: [refused(0), refused(-1), refused(NaN)],
      })
    })

    test('a framebuffer takes wrap, wrapS and wrapT as a texture does, clamp by default', async () => {
      expect(await play(page, 'framebufferWraps')).toEqual({
        plain: ['clamp', 'clamp', 'clamp', 'clamp'],
        repeat: ['repeat', 'repeat', 'repeat', 'repeat'],
        apart: ['repeat', 'mirror', 'repeat', 'mirror'],
      })
    })

    test('alpha is premultiplied: half-transparent red over black is half red', async () => {
      const [r, g, b, a] = await play(page, 'premultiplied')
      expect(Math.abs(r - 128)).toBeLessThanOrEqual(1)
      expect([g, b, a]).toEqual([0, 0, 255])
    })

    test('a framebuffer is drawn into, then read as a texture', async () => {
      expect(await play(page, 'throughFramebuffer')).toEqual([0, 255, 0, 255])
    })

    test('mipmaps: a texture drawn far smaller averages instead of picking one texel', async () => {
      const { mipmapped, plain } = await play(page, 'shrunk')
      expect(Math.abs(mipmapped - 128)).toBeLessThanOrEqual(24)
      expect([0, 255]).toContain(plain)
    })

    test('an OffscreenCanvas works as the surface', async () => {
      expect(await play(page, 'offscreen')).toEqual([255, 255, 0, 255])
    })

    test("a shader that doesn't compile says which, and quotes its line", async () => {
      const message = await play(page, 'shaderError')
      expect(message).toContain("cable: the fragment shader doesn't compile")
      expect(message).toContain('| uniform vec9 u_color;')
    })

    test('a shader in GLSL ES 1.00 is told which words to change into what, as cable compiles GLSL ES 3.00', async () => {
      const message = await play(page, 'es100')
      expect(message).toContain("cable: the fragment shader doesn't compile")
      expect(message).toContain(ES100_HINT)
    })

    test('a broken shader first drawn while the context is lost says what is wrong on every frame after it is back', async () => {
      const seen = await play(page, 'es100AfterLoss')
      expect(seen.whileLost).toBe('no error') // nothing is drawn, nothing compiles
      for (const message of seen.frames) expect(message).toContain(ES100_HINT)
    })

    test('a program of its own that no longer compiles once the context is back says so on every draw, not that it has no attributes', async () => {
      const frames: string[] = await play(page, 'ownProgramAfterLoss')
      for (const message of frames) expect(message).toContain(ES100_HINT)
    })

    test("an input the program doesn't have is an error naming what it has", async () => {
      expect(await play(page, 'unknownInput')).toBe(
        'cable: the program has no uniform "u_colour" (it has: u_color)',
      )
    })

    test('without WebGL2 it says so (Chromium with its own reason: the canvas has another kind)', async () => {
      expect(await play(page, 'noWebgl2')).toMatch(
        /^cable: (this browser gives )?no WebGL2 context here/,
      )
    })

    test('a canvas that gives no context the first time is asked once more, at once, and the context it gives then draws', async () => {
      expect(await play(page, 'refusedOnce')).toEqual({
        asked: 2,
        message: 'no error',
        drawn: [255, 0, 0, 255],
      })
    })

    test("a canvas that gives no context twice throws with the browser's own reason, asked no more", async () => {
      expect(await play(page, 'alwaysRefused')).toEqual({
        asked: 2,
        message:
          'cable: no WebGL2 context here (the GPU process is still starting); asked twice, the browser gave none, so the page shows its HTML',
      })
    })

    for (const surface of ['canvas', 'OffscreenCanvas'])
      test(`a lost context on a ${surface}: nothing throws or logs while it is gone, and what was made draws the same when it is back`, async () => {
        const logged: string[] = []
        page.on('console', (message) => logged.push(message.text()))
        const scenario =
          surface === 'canvas' ? 'lostAndBack' : 'lostAndBackOffscreen'
        const read = await play(page, scenario)
        const BLUE = [0, 0, 255, 255]
        expect(read).toEqual({
          before: BLUE,
          whileLost: 'no error',
          after: BLUE,
          madeWhileLost: BLUE,
          layerAfter: [0, 0, 0, 0], // a framebuffer comes back empty: what was drawn into it went with the context
          calls: { lost: 1, restored: 1 },
        })
        const start = logged.indexOf('lost: start')
        expect(logged.slice(start + 1, logged.indexOf('lost: end'))).toEqual([])
        page.removeAllListeners('console')
      })

    test("freeing after a lost context deletes only the new context's objects: the old ones went with it, and deleting them would log", async () => {
      const logged: string[] = []
      page.on('console', (message) => logged.push(message.text()))
      expect(await play(page, 'freedAfterLoss')).toEqual({
        remade: true,
        remadeFreed: true,
      })
      const start = logged.indexOf('freeing: start')
      expect(logged.slice(start + 1, logged.indexOf('freeing: end'))).toEqual(
        [],
      )
      page.removeAllListeners('console')
    })

    test('a resource is freed by its own signal, while the context lives', async () => {
      expect(await play(page, 'freed')).toEqual([true, false])
    })

    test('a texture freed by its signal throws when it is drawn, given pixels, copied into or passed, also after a lost context comes back; one still kept draws as before', async () => {
      const freed =
        'cable: this was freed when its signal aborted, and something still draws with it; take the nodes that use it out of the scene, or make it again (load the texture again)'
      expect(await play(page, 'drawnFreed')).toEqual({
        thrown: { render: freed, upload: freed, copy: freed, pass: freed },
        afterLoss: freed,
        keptDrawn: [0, 0, 255, 255],
      })
    })

    test('a resource made with a signal that had already aborted throws, saying so, and what it made on the GPU is deleted at once', async () => {
      const message =
        "cable: this was made with a signal that had already aborted (its own, or its gpu's), so nothing would ever free it; make it with a signal that is still running"
      expect(await play(page, 'madeWithAbortedSignal')).toEqual({
        thrown: { buffer: message, texture: message },
        bufferDeleted: true,
        textureDeleted: true,
      })
    })

    test("a cable on a canvas whose earlier cable ended throws, saying to draw on a new canvas: that canvas's context stays lost", async () => {
      expect(await play(page, 'reusedCanvas')).toBe(
        "cable: this canvas's context was ended by an earlier cable; draw on a new canvas",
      )
    })

    test('particles drawn the first time copy every column and the frames, whatever upload says', async () => {
      const RED = [255, 0, 0, 255]
      expect(await play(page, 'particlesFirstDraw')).toEqual({
        covered: [RED, RED],
        beside: [0, 0, 0, 255],
      })
    })

    test("a texture is its source's own size: an image's natural one, not the size it is shown at; a video with no frame yet, none; a measured box, an empty texture of that size", async () => {
      expect(await play(page, 'sourceSizes')).toEqual({
        image: [2, 2],
        video: [0, 0],
        box: [3, 2],
      })
    })

    test("a picture from another document (an iframe's canvas) is uploaded as a picture, not as an empty texture of its size", async () => {
      expect(await play(page, 'fromAnotherDocument')).toEqual([255, 0, 0, 255])
    })

    test('a draw that throws partway leaves no state behind: the next draw reads its attribute per vertex, and the next clear paints colour', async () => {
      expect(await play(page, 'renderLeavesNoState')).toEqual({
        typo: 'cable: the program has no uniform "u_colour" (it has: u_color)',
        afterTypo: [255, 0, 0, 255],
        fewIndices: 'cable: render reads 6 indices; the indices hold 3',
        afterIndices: [0, 0, 255, 255],
      })
    })

    test('cable given a signal that had already aborted throws, saying so, with its reason as the cause, and leaves the canvas without a context', async () => {
      expect(await play(page, 'startedWithAbortedSignal')).toEqual({
        message:
          'cable: its signal had already aborted, so nothing would ever release the context; start it with a signal that is still running',
        causeIsReason: true,
        canvasUntouched: true,
      })
    })
  })
}
