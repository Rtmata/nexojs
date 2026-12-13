import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeChanged } from './output'

const dirs: string[] = []
afterAll(() => Promise.all(dirs.map((d) => rm(d, { recursive: true }))))

const bytes = (text: string) => ({ bytes: new TextEncoder().encode(text) })

describe('writeChanged', () => {
  test('a file that becomes a folder, and a folder that becomes a file, are written over', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'windmill-output-'))
    dirs.push(dir)
    await writeChanged(dir, new Map([['feed', bytes('a file')]]))

    await writeChanged(dir, new Map([['feed/item.html', bytes('in a folder')]]))
    expect(await readFile(join(dir, 'feed/item.html'), 'utf8')).toBe(
      'in a folder',
    )

    await writeChanged(dir, new Map([['feed', bytes('a file again')]]))
    expect(await readFile(join(dir, 'feed'), 'utf8')).toBe('a file again')
  })
})
