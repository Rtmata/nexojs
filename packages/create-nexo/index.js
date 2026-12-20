#!/usr/bin/env node
// create-nexo: starts a Nexo project from a template.
//   bun create nexo my-app [--template web|static]
//   npm create nexo my-app -- --template web
// `npm create` runs this file with Node, `bun create` with Bun or with Node
// (bunx follows the shebang), so it uses only what both have: node:fs,
// node:path, node:readline, node:util.
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'

/** Each template, by the name `--template` takes, and the line the question shows for it. */
const TEMPLATES = {
  web: 'a server: pages answered on each request, a form, a panel (keep, boat, omino, bridge, panel, glyph)',
  static:
    'plain files for any static host, built ahead of time (windmill, omino, panel, glyph)',
}

const USAGE = 'usage: bun create nexo <folder> [--template web|static]'

// npm's rule for a package's name, which the folder's name becomes: lowercase,
// no spaces, nothing a URL would have to escape, not starting with a dot or an underscore.
const PACKAGE_NAME = /^[a-z0-9-][a-z0-9._-]*$/
const PACKAGE_NAME_MAX_LENGTH = 214

/**
 * @param {string} message
 * @returns {never}
 */
function fail(message) {
  console.error(`create-nexo: ${message}`)
  process.exit(1)
}

/** Asks for a template until the answer is one, or `null` when the input ends first. */
async function askTemplate() {
  console.log('Which template?')
  // the descriptions in one column, past the longest name
  const nameWidth =
    Math.max(...Object.keys(TEMPLATES).map((name) => name.length)) + 1
  for (const [templateName, description] of Object.entries(TEMPLATES))
    console.log(`  ${templateName.padEnd(nameWidth)} ${description}`)
  const lines = createInterface({
    input: process.stdin,
    output: process.stdout,
  })
  lines.setPrompt(`Template (${Object.keys(TEMPLATES).join(' or ')}): `)
  lines.prompt()
  try {
    // Line by line rather than `question()`: Bun's never settles when the input ends.
    for await (const line of lines) {
      const answer = line.trim()
      if (Object.hasOwn(TEMPLATES, answer)) return answer
      lines.prompt()
    }
    return null
  } finally {
    lines.close()
  }
}

// What was asked
let parsed
try {
  parsed = parseArgs({
    options: { template: { type: 'string' } },
    allowPositionals: true,
  })
} catch (error) {
  // parseArgs throws a TypeError saying what it couldn't read
  fail(`${/** @type {TypeError} */ (error).message}\n${USAGE}`)
}
const [folder, ...extra] = parsed.positionals
if (folder === undefined) fail(`say which folder to create\n${USAGE}`)
if (extra.length > 0)
  fail(`one folder at a time, got ${parsed.positionals.join(', ')}\n${USAGE}`)

// The folder: new or empty, and its name a package name
const projectPath = resolve(folder)
const packageName = basename(projectPath)
if (
  !PACKAGE_NAME.test(packageName) ||
  packageName.length > PACKAGE_NAME_MAX_LENGTH
)
  fail(
    `"${packageName}" can't be a package's name: use lowercase letters, digits, "-", "." or "_" (not first), as "my-app"`,
  )
const isNewOrEmpty =
  !existsSync(projectPath) ||
  (statSync(projectPath).isDirectory() && readdirSync(projectPath).length === 0)
if (!isNewOrEmpty)
  fail(`${folder} already exists: pick a new folder or an empty one`)

// The template
const template = parsed.values.template ?? (await askTemplate())
if (template === null) fail(`no template chosen\n${USAGE}`)
if (!Object.hasOwn(TEMPLATES, template))
  fail(
    `there is no template "${template}": pick ${Object.keys(TEMPLATES).join(' or ')}`,
  )

// The copy, with its name
cpSync(join(import.meta.dirname, 'templates', template), projectPath, {
  recursive: true,
})
// npm leaves every .gitignore out of a package, so the templates carry it as _gitignore
renameSync(join(projectPath, '_gitignore'), join(projectPath, '.gitignore'))
const manifestPath = join(projectPath, 'package.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
manifest.name = packageName
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

console.log(`
Created ${folder} from the ${template} template. Nexo runs on Bun (https://bun.sh).

Next:
  cd ${folder}
  bun install
  bun run dev`)
