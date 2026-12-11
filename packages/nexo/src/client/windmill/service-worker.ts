/**
 * Pieces for the app's own service worker: the list of what the build
 * made, and the common ways to answer from a cache, each registering its
 * own listeners on the worker. They run in the worker, not on the page:
 * windmill's build bundles the file given as `serviceWorker` into `/sw.js`
 * with the list inside it, and the page registers it.
 *
 *   // src/service-worker.ts
 *   import {
 *     built,
 *     cleanOld,
 *     networkFirst,
 *     precache,
 *   } from '@nexoamigos/nexo/windmill/service-worker'
 *
 *   precache([...built.immutable, ...built.pages])
 *   networkFirst(built.pages, { offline: '/offline' })
 *   cleanOld(built.version)
 */

/** What the build made, as the worker gets it. */
export interface Built {
  /** A hash of the build: `precache` fills the cache `windmill-<version>`. */
  readonly version: string
  /** The URLs whose names change with their content: scripts, stylesheets, hashed files, image variants (their source maps left out). */
  readonly immutable: readonly string[]
  /** The prerendered pages' paths. */
  readonly pages: readonly string[]
}

/** The list, written into `/sw.js` by the build; undefined in any other bundle. */
declare const __nexoBuilt: Built | undefined

/** The parts of an event that keep the worker alive until a promise settles. */
interface WaitingEvent extends Event {
  waitUntil(promise: Promise<unknown>): void
}

/** A request the worker may answer itself. */
interface FetchingEvent extends WaitingEvent {
  readonly request: Request
  respondWith(response: Promise<Response>): void
}

/**
 * What these pieces use of the worker's global scope: TypeScript's DOM
 * types describe a page's, not a service worker's.
 */
declare const self: {
  readonly location: { readonly href: string }
  readonly clients: { claim(): Promise<void> }
  addEventListener(
    type: 'install' | 'activate',
    listener: (event: WaitingEvent) => void,
  ): void
  addEventListener(
    type: 'fetch',
    listener: (event: FetchingEvent) => void,
  ): void
}

/**
 * What the build made: its version, the hashed files and the prerendered
 * pages. In a worker bundled any other way (no build ran) it is empty,
 * of version `'dev'`.
 *
 *   precache([...built.immutable, ...built.pages])
 */
export const built: Built =
  typeof __nexoBuilt === 'undefined'
    ? { version: 'dev', immutable: [], pages: [] }
    : __nexoBuilt

/** The caches these pieces fill are named with this prefix: `cleanOld` deletes only those, never the app's own. */
const PREFIX = 'windmill-'

/** The cache of this build's files: `windmill-<version>`. */
function cacheOf(version: string): string {
  return PREFIX + version
}

/**
 * Stores these URLs when the worker installs, in the cache named
 * `windmill-<built.version>` (the worker installs only once all are stored), and
 * answers requests for them from that cache first. Navigations are left to
 * `networkFirst`, so a stored page is never shown when a newer one can be
 * fetched.
 *
 *   precache([...built.immutable, ...built.pages])
 */
export function precache(urls: readonly string[]): void {
  const listed = new Set(
    urls.map((url) => new URL(url, self.location.href).href),
  )
  self.addEventListener('install', (event) => {
    event.waitUntil(
      caches
        .open(cacheOf(built.version))
        .then((cache) => cache.addAll([...urls])),
    )
  })
  self.addEventListener('fetch', (event) => {
    const { request } = event
    if (request.method !== 'GET' || request.mode === 'navigate') return
    if (!listed.has(request.url)) return
    event.respondWith(
      caches
        .open(cacheOf(built.version))
        .then((cache) => cache.match(request))
        .then((stored) => stored ?? fetch(request)),
    )
  })
}

/**
 * Answers navigations to these pages from the network first; without
 * one, with the page's stored copy, else with the `offline` page, which
 * must be stored too (list it in `precache`). A page's query string is
 * ignored when matching, not when looking for its copy: `/search?q=pac`
 * offline shows the offline page.
 *
 *   networkFirst([...built.pages, '/search'], { offline: '/offline' })
 */
export function networkFirst(
  urls: readonly string[],
  options: { offline: string },
): void {
  const pathOf = (url: URL) => url.origin + url.pathname
  const pages = new Set(
    urls.map((url) => pathOf(new URL(url, self.location.href))),
  )
  const offline = new URL(options.offline, self.location.href).href
  self.addEventListener('fetch', (event) => {
    const { request } = event
    if (request.mode !== 'navigate' || !pages.has(pathOf(new URL(request.url))))
      return
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(cacheOf(built.version))
        const stored =
          (await cache.match(request)) ?? (await cache.match(offline))
        if (stored) return stored
        throw new Error(
          `windmill: networkFirst: offline, and ${options.offline} isn't stored; list it in precache`,
        )
      }),
    )
  })
}

/**
 * When the worker activates, deletes the caches older builds' pieces
 * filled (`windmill-…` but this `version`'s), leaving the app's own
 * caches as they are, then takes control of the pages already open, so
 * they use this worker without a reload.
 *
 *   cleanOld(built.version)
 */
export function cleanOld(version: string): void {
  self.addEventListener('activate', (event) => {
    event.waitUntil(
      (async () => {
        const names = await caches.keys()
        await Promise.all(
          names
            .filter(
              (name) => name.startsWith(PREFIX) && name !== cacheOf(version),
            )
            .map((name) => caches.delete(name)),
        )
        await self.clients.claim()
      })(),
    )
  })
}
