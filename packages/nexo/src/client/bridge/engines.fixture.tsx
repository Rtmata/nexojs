/**
 * What engines.browser.test.tsx mounts beside the served bridge: omino in
 * its own bundle, as an app's client entry would be, so the sheets both
 * share meet only through the document.
 */
import * as connector from '../../shared/connector/index'
import { withRules } from '../../shared/omino/with-rules'
import { mount } from '../omino/index'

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
