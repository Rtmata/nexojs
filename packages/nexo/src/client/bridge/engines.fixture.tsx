/**
 * What engines.browser.test.tsx mounts beside the served bridge: omino in
 * its own bundle, as an app's client entry would be, so the sheets both
 * share meet only through the document; and a loader of its own, for what
 * only a loader shows.
 */
import * as connector from '../../shared/connector/index'
import { withRules } from '../../shared/omino/with-rules'
import { mount } from '../omino/index'
import { ResponseCache } from './cache'
import { Loader } from './loader'

/** A mount of `withRules([rule], …)` into the element `selector` finds; `stop()` ends its life. */
;(window as any).mountRules = (selector: string, rule: string) => {
  const controller = new AbortController()
  mount(
    withRules([rule], <p class="ruled">mounted</p>),
    document.querySelector(selector)!,
    { signal: controller.signal, reactivity: connector },
  )
  ;(window as any).stopMount = () => controller.abort()
}

/** A page fresh in the cache while a prefetch of it is still on its way, asked for with a signal already aborted: how many rejections were left unhandled. */
;(window as any).cachedWhilePrefetching = async () => {
  const unhandled: unknown[] = []
  const onUnhandled = (event: PromiseRejectionEvent) => {
    unhandled.push(event.reason)
    event.preventDefault()
  }
  addEventListener('unhandledrejection', onUnhandled)
  const fetchBefore = window.fetch
  const never = () => new Promise<Response>(() => {})
  window.fetch = Object.assign(never, fetchBefore) // the prefetch never answers
  const cache = new ResponseCache(60_000)
  const loader = new Loader(cache)
  const url = new URL('/cached', location.href)
  void loader.prefetch(url, [], { priority: 'low' })
  cache.set(url.href, {
    html: '<p>cached</p>',
    url: url.href,
    status: 200,
    etag: null,
    cacheControl: null,
  })
  await loader.load({ url, method: 'GET', segments: [] }, AbortSignal.abort())
  await new Promise((done) => setTimeout(done, 50))
  window.fetch = fetchBefore
  removeEventListener('unhandledrejection', onUnhandled)
  return unhandled.length
}
