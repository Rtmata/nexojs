/**
 * The package README's links to the repository pinned to the version being
 * packed (`…/blob/v0.1.0/…` → `…/blob/v<version>/…`): npm shows that
 * README for the version, and a link to `main` would show code that
 * version doesn't have. `prepack` runs it.
 *
 *   bun scripts/pin-readme.ts
 */
import { renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const REPOSITORY_LINK =
  /(https:\/\/github\.com\/Rtmata\/nexojs\/(?:blob|tree)\/)v[^/]+\//g

/**
 * A text's links into Nexo's repository at a version tag, moved to
 * `version`'s tag; other links stay.
 *
 *   pinnedTo('…/nexojs/blob/v0.1.0/README.md', '0.2.0') // '…/nexojs/blob/v0.2.0/README.md'
 */
export function pinnedTo(text: string, version: string): string {
  return text.replace(REPOSITORY_LINK, `$1v${version}/`)
}

if (import.meta.main) {
  const PACKAGE = resolve(import.meta.dir, '../packages/nexo')
  const README = resolve(PACKAGE, 'README.md')
  const { version } = await Bun.file(resolve(PACKAGE, 'package.json')).json()
  const text = await Bun.file(README).text()
  const pinned = pinnedTo(text, version)
  if (pinned !== text) {
    // written aside and renamed, so a failure never leaves half a README
    const aside = `${README}.${process.pid}`
    writeFileSync(aside, pinned)
    renameSync(aside, README)
    console.log(`README links pinned to v${version}`)
  }
}
