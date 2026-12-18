import {
  copyFile,
  link,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'

/** What a file of the build holds: bytes made by the build, or a file on disk it links to. */
export type Source = { bytes: Uint8Array } | { file: string }

/** How many files a write touched. */
export interface Written {
  written: number
  unchanged: number
  removed: number
}

/**
 * Makes `dir` hold exactly `files` (paths inside it → what each holds),
 * touching only what changed: a file whose bytes are the same, or a link
 * still to the same file, is left as it is, so it keeps its date and its
 * ETag, and browsers and CDNs keep their copies. A file on disk is linked
 * (the same bytes, no copy), or copied with its date where a link can't
 * go (another disk). Every file `files` doesn't name is removed, and the
 * folders left empty. A file of the last build in the way of a folder (or
 * a folder in the way of a file) is removed; two of `files` in each
 * other's way (`feed` and `feed/logo.png`) throw before anything is
 * written. A file is written beside its place, then moved
 * there: a page being read never shows half written, and a linked file is
 * never written through.
 *
 *   await writeChanged('./dist', new Map([['public/index.html', { bytes }]]))
 */
export async function writeChanged(
  dir: string,
  files: ReadonlyMap<string, Source>,
): Promise<Written> {
  const counts: Written = { written: 0, unchanged: 0, removed: 0 }
  // the folders a path is inside, outermost first: `a/b/c.png` → `a`, `a/b`
  const foldersOf = (path: string) => {
    const parts = dirname(path)
      .split(sep)
      .filter((part) => part !== '.')
    return parts.map((_, at) => join(...parts.slice(0, at + 1)))
  }

  // two of `files` in each other's way (`feed` and `feed/logo.png`), found before anything is written: the output stays as it was
  for (const path of files.keys()) {
    const file = foldersOf(path).find((folder) => files.has(folder))
    if (file) throw clash(file, path)
  }

  // each file, unless it already holds what it should
  for (const [path, source] of files) {
    const target = join(dir, path)
    const draft = `${target}.windmill-draft`

    // a file of the last build where a folder now goes, or a folder where a file now goes, leaves first
    for (const folder of foldersOf(path)) {
      const there = await stat(join(dir, folder)).catch(() => null)
      if (!there?.isFile()) continue
      await rm(join(dir, folder))
      counts.removed++
    }
    if ((await stat(target).catch(() => null))?.isDirectory()) {
      await rm(target, { recursive: true })
      counts.removed++
    }
    const present = await stat(target).catch(() => null)
    await mkdir(dirname(target), { recursive: true })
    if ('bytes' in source) {
      const same =
        present?.size === source.bytes.length &&
        (await readFile(target)).equals(source.bytes)
      if (same) {
        counts.unchanged++
        continue
      }
      await writeFile(draft, source.bytes)
    } else {
      const original = await stat(source.file)
      const same =
        present !== null &&
        ((present.ino === original.ino && present.dev === original.dev) ||
          (present.size === original.size &&
            present.mtimeMs === original.mtimeMs))
      if (same) {
        counts.unchanged++
        continue
      }
      await rm(draft, { force: true })
      await link(source.file, draft).catch(async (error) => {
        if (error?.code !== 'EXDEV') throw error
        await copyFile(source.file, draft)
        await utimes(draft, original.atime, original.mtime)
      })
    }
    await rename(draft, target)
    counts.written++
  }

  // every other file, then the folders left empty, deepest first
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  const folders: string[] = []
  for (const entry of entries) {
    const path = join(entry.parentPath, entry.name)
    if (entry.isDirectory()) {
      folders.push(path)
      continue
    }
    if (files.has(relative(dir, path))) continue
    await rm(path)
    counts.removed++
  }
  for (const folder of folders.sort((a, b) => b.length - a.length))
    if ((await readdir(folder)).length === 0) await rmdir(folder)

  return counts
}

function clash(file: string, inFolder: string): Error {
  return new Error(
    `windmill: ${file} is a file of this build and the folder of ${inFolder}; change one of their paths`,
  )
}
