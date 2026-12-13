import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boat } from '../../../shared/boat'
import { keep } from '../keep'
import { FolderIndex, FolderWalker } from './folder-index'

let root: string
let folder: string

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'keep-index-'))
  folder = join(root, 'public')
  await mkdir(join(folder, 'img'), { recursive: true })
  await mkdir(join(folder, '.git'))
  await mkdir(join(folder, '.well-known'))
  await writeFile(join(folder, 'img', 'nes.png'), 'png')
  await writeFile(join(folder, '.env'), 'SECRET=1')
  await writeFile(join(folder, '.git', 'config'), 'git')
  await writeFile(join(folder, '.well-known', 'security.txt'), 'contact')
  await writeFile(join(root, 'outside.txt'), 'outside')
  await symlink(join(root, 'outside.txt'), join(folder, 'escape.txt'))
})

afterAll(() => rm(root, { recursive: true }))

const get = (server: { fetch(r: Request): Promise<Response> }, path: string) =>
  server.fetch(new Request(`http://museo.test${path}`))

describe('static files: what may be served', () => {
  test('lists only public files that stay inside the folder', async () => {
    expect(
      [...(await new FolderWalker(folder).walk())!.files.values()].sort(),
    ).toEqual(['.well-known/security.txt', 'img/nes.png'])
  })

  test('hidden files, symlinks out and null bytes are never served', async () => {
    const server = keep({ router: boat(), static: folder })
    expect((await get(server, '/.env')).status).toBe(404)
    expect((await get(server, '/.git/config')).status).toBe(404)
    expect((await get(server, '/escape.txt')).status).toBe(404)
    expect((await get(server, '/img/nes.png%00.txt')).status).toBe(404)
    expect(await (await get(server, '/.well-known/security.txt')).text()).toBe(
      'contact',
    )
  })
})

describe('static files: the index while listening', () => {
  test('new files, also in new folders, are indexed; deleted ones leave it', async () => {
    const dir = await mkdtemp(join(root, 'live-'))
    const index = new FolderIndex(dir)
    await index.start()
    try {
      await mkdir(join(dir, 'covers'))
      await writeFile(join(dir, 'covers', 'snes.png'), 'snes')
      await until(() => index.find('covers/snes.png') === 'covers/snes.png')

      await rm(join(dir, 'covers', 'snes.png'))
      await until(() => index.find('covers/snes.png') === undefined)
    } finally {
      index.stop()
    }
  })

  test('the disk has the last word: a file deleted a moment ago is a 404', async () => {
    const dir = await mkdtemp(join(root, 'gone-'))
    await writeFile(join(dir, 'snes.png'), 'snes')
    const log = spyOn(console, 'log').mockImplementation(() => {})
    const server = keep({ router: boat(), static: dir })
    await server.listen(0)
    try {
      await rm(join(dir, 'snes.png'))
      // Indexed when listening began; nothing waits for the index to notice.
      expect((await get(server, '/snes.png')).status).toBe(404)
    } finally {
      await server.stop()
      log.mockRestore()
    }
  })
})

/**
 * Resolves once `settled()` holds: the index tells by its own answer
 * (`find` is `null` while a change is being indexed). Throws after 4 s.
 */
async function until(settled: () => boolean): Promise<void> {
  const deadline = performance.now() + 4000
  while (!settled()) {
    if (performance.now() > deadline)
      throw new Error('the index did not settle within 4 s')
    await Bun.sleep(5) // a turn for the watcher's events and the rebuild
  }
}

/** inotify watches this process holds, counted the way the kernel reports them. */
async function inotifyWatches(): Promise<number> {
  const { readdir, readFile } = await import('node:fs/promises')
  let count = 0
  for (const fd of await readdir(`/proc/${process.pid}/fdinfo`)) {
    const info = await readFile(
      `/proc/${process.pid}/fdinfo/${fd}`,
      'utf8',
    ).catch(() => '')
    count += (info.match(/^inotify wd:/gm) ?? []).length
  }
  return count
}

describe('static files: watching', () => {
  test.if(process.platform === 'linux')(
    'watching costs one inotify watch per folder (Bun 1.4); watch: false costs none',
    async () => {
      const log = spyOn(console, 'log').mockImplementation(() => {})
      const big = await mkdtemp(join(root, 'big-'))
      for (const d of ['a', 'b', 'c']) {
        await mkdir(join(big, d))
        for (let i = 0; i < 40; i++)
          await writeFile(join(big, d, `${i}.png`), 'x')
      }
      try {
        expect(await watchesFor(big, true)).toBe(4) // the root and its three folders, not the 120 files
        expect(await watchesFor(big, false)).toBe(0)
      } finally {
        log.mockRestore()
      }
    },
  )

  test('watch: false: no index at all; every file comes from disk, those written later too', async () => {
    const log = spyOn(console, 'log').mockImplementation(() => {})
    const still = await mkdtemp(join(root, 'still-'))
    await writeFile(join(still, 'a.png'), 'a')
    const before = process.platform === 'linux' ? await inotifyWatches() : 0
    const server = keep({
      router: boat(),
      static: { dir: still, at: '/still', watch: false },
    })
    await server.listen(0)
    try {
      if (process.platform === 'linux')
        expect(await inotifyWatches()).toBe(before)
      expect(await (await get(server, '/still/a.png')).text()).toBe('a')
      await writeFile(join(still, 'b.png'), 'b')
      expect(await (await get(server, '/still/b.png')).text()).toBe('b')
      expect((await get(server, '/still/c.png')).status).toBe(404)
    } finally {
      await server.stop()
      log.mockRestore()
    }
  })

  test('watch takes true or false only', () => {
    expect(() =>
      keep({
        router: boat(),
        static: { dir: folder, at: '/', watch: 'no' as never },
      }),
    ).toThrow('keep: static watch takes true or false, not "no"')
  })
})

describe('static files: the index stays honest', () => {
  test('a folder that loops back on itself is still served from disk', async () => {
    const looped = join(root, 'looped')
    await mkdir(looped)
    await writeFile(join(looped, 'a.txt'), 'a')
    await symlink(looped, join(looped, 'self'))
    const log = spyOn(console, 'log').mockImplementation(() => {})
    const server = keep({ router: boat(), static: looped })
    await server.listen(0)
    try {
      expect(await (await get(server, '/a.txt')).text()).toBe('a')
    } finally {
      await server.stop()
      log.mockRestore()
    }
  })

  test("a folder whose own path can't be resolved is said, not passed over", async () => {
    const loop = join(root, 'loop')
    await symlink(loop, loop)
    const warns = spyOn(console, 'warn').mockImplementation(() => {})
    const found = await new FolderWalker(loop).walk()
    const said = warns.mock.calls.flat().map(String)
    warns.mockRestore()
    expect(found).toBeNull()
    expect(said).toContain(
      `keep: ${loop} could not be indexed; files are looked up on disk instead\n`,
    )
  })

  test("two folders on one path: the second one's hidden files are reported", async () => {
    const first = join(root, 'first')
    const second = join(root, 'second')
    await mkdir(first)
    await mkdir(second)
    await writeFile(join(first, 'logo.png'), '1')
    await writeFile(join(second, 'logo.png'), '2')
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const log = spyOn(console, 'log').mockImplementation(() => {})
    const server = keep({ router: boat(), static: [first, second] })
    await server.listen(0)
    await server.stop()
    expect(warn.mock.calls.flat().join('\n')).toContain(`static: ${first} at /`)
    warn.mockRestore()
    log.mockRestore()
  })

  test('a missing folder stops listen() with a clear error', async () => {
    const server = keep({ router: boat(), static: join(root, 'nope') })
    await expect(server.listen(0)).rejects.toThrow('does not exist. Create it')
  })
})

/** The inotify watches a server listening on `dir` adds. */
async function watchesFor(dir: string, watch: boolean): Promise<number> {
  const before = await inotifyWatches()
  const server = keep({ router: boat(), static: { dir, at: '/', watch } })
  await server.listen(0)
  try {
    return (await inotifyWatches()) - before
  } finally {
    await server.stop()
  }
}
