import { followed } from './followed'
import { REDUCED_MOTION_QUERY, reducedMotion } from './reduce'
import { speedOf } from './speed'

/** What `forwardMotion` posts to a worker, and `followMotion` applies: the speed that reaches `<html>`, and the motion preference. */
type MotionMessage = {
  readonly type: 'theater:motion'
  readonly speed: number
  readonly reduced: boolean
}

/**
 * The page's half of theater in a worker, until `signal` aborts: the
 * speed that reaches `<html>` (`--theater-speed`, as `speedOf` reads it)
 * and the visitor's motion preference are posted to `worker` now, and
 * again each time either changes (`{ type: 'theater:motion', speed,
 * reduced }`; your own `onmessage` sees it too: skip the `theater:`
 * ones). The preference is watched through its media query. The speed is
 * read again on every change of `<html>`'s attributes, its `style` and
 * `class` included, so `setSpeed(document.documentElement, …)` and a
 * class whose CSS sets the speed both reach the worker; a stylesheet
 * added or changed later reaches it with `<html>`'s next change.
 *
 *   const offscreen = canvas.transferControlToOffscreen()
 *   worker.postMessage({ canvas: offscreen }, [offscreen])
 *   forwardMotion(worker, { signal })
 *
 * Only on the page: a worker has no `<html>` and no `matchMedia`; there,
 * `followMotion` uses what this posts.
 */
export function forwardMotion(
  worker: { postMessage(message: unknown): void },
  { signal }: { readonly signal: AbortSignal },
): void {
  if (typeof document === 'undefined')
    throw new Error(
      "theater: forwardMotion is the page's half (it reads <html> and the motion preference); in the worker, followMotion(self, { signal }) uses what the page posts",
    )
  if (signal.aborted) return
  let posted: MotionMessage | null = null
  /** The speed and the preference now, posted when they differ from the last ones posted. */
  const post = () => {
    const speed = speedOf(document.documentElement)
    const reduced = reducedMotion()
    if (posted?.speed === speed && posted.reduced === reduced) return
    posted = { type: 'theater:motion', speed, reduced }
    worker.postMessage(posted)
  }
  post()
  matchMedia(REDUCED_MOTION_QUERY).addEventListener('change', post, {
    signal,
  })
  // A custom property has no change event: what can change the one
  // <html> computes is its own style and its attributes (a class, a
  // data- attribute a rule reads); `post` reads it again and sends it
  // only if it changed.
  const observer = new MutationObserver(post)
  observer.observe(document.documentElement, { attributes: true })
  signal.addEventListener('abort', () => observer.disconnect(), {
    once: true,
  })
}

/**
 * The worker's half of `forwardMotion(worker, { signal })`: what the page
 * posts becomes the speed and the motion preference theater uses in this
 * worker (`animate` on values, sequences of values and functions,
 * `reducedMotion()`), until `signal` aborts. Until the first message it
 * is speed 1 and no reduced motion. It listens from the moment it is
 * called: call it when the worker starts, or have the page start
 * `forwardMotion` after the message that makes the worker call it. It
 * listens to `scope`'s messages: the worker's own `self`, or a
 * `MessagePort` the page posts to.
 *
 *   followMotion(self, { signal })
 *   animate([0, 1], (t) => (logo.alpha = t), { duration: 300 }) // at the page's speed
 */
export function followMotion(
  scope: {
    addEventListener(
      type: 'message',
      listener: (event: MessageEvent) => void,
      options: { readonly signal: AbortSignal },
    ): void
  },
  { signal }: { readonly signal: AbortSignal },
): void {
  if (typeof document !== 'undefined')
    throw new Error(
      "theater: followMotion is the worker's half; on the page theater reads <html> and the motion preference itself (forwardMotion(worker, { signal }) posts them to a worker)",
    )
  const apply = ({ data }: MessageEvent<MotionMessage>) => {
    if (data?.type !== 'theater:motion') return
    followed.speed = data.speed
    followed.reduced = data.reduced
  }
  scope.addEventListener('message', apply, { signal })
}
