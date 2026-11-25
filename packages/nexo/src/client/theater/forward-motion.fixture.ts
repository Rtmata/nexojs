/**
 * theater in a module worker, with nothing standing in for the page: the
 * page forwards its speed and motion preference (`forwardMotion`), the
 * worker follows them (`followMotion`) and runs a value, a sequence with
 * a function segment, a jump and a tween on its own frame loop. The
 * worker answers each string the page posts with `{ answer }`. One
 * bundle, both halves: no `document` means the worker.
 */
import { followMotion, forwardMotion } from '../motion/forward'
import { reducedMotion } from '../motion/reduce'
import { setSpeed } from '../motion/speed'
import { animate } from './animate'
import { tween } from './tween'

/** What a worker's message throws, or nothing. */
function thrown(run: () => unknown): string | null {
  try {
    run()
    return null
  } catch (error) {
    return (error as Error).message
  }
}

/** Everything theater runs in the worker, and what it saw. */
async function run() {
  const values: number[] = []
  const value = animate([0, 100], (v) => values.push(v), { duration: 100 })
  await value.finished
  const written: number[] = []
  const calls: string[] = []
  const sequence = animate([
    [[0, 10], (v: number) => written.push(v), { duration: 100 }],
    [() => calls.push('called')],
    [[10, 20], (v: number) => written.push(v), { duration: 100 }],
  ])
  await sequence.finished
  const jump = animate([0, 1], () => {}, { duration: 1000, reduce: 'jump' })
  const counted: number[] = []
  const count = tween((n) => counted.push(n), 0)
  await count.set(5, { duration: 50 }).finished
  return {
    reduced: reducedMotion(),
    valueTime: value.currentTime,
    valueEnd: values.at(-1),
    sequenceDuration: sequence.duration,
    sequenceEnd: written.at(-1),
    calls,
    jump: jump.playState,
    tweenEnd: counted.at(-1),
  }
}

if (typeof document === 'undefined') {
  let following: AbortController | null = null
  const answer = (answer: unknown) => self.postMessage({ answer })
  self.addEventListener('message', async ({ data }: MessageEvent) => {
    if (typeof data !== 'string') return // the page's `theater:motion`, for followMotion
    try {
      if (data === 'run') answer(await run())
      else if (data === 'follow') {
        following = new AbortController()
        followMotion(self, { signal: following.signal })
        answer('following')
      } else if (data === 'unfollow') {
        following!.abort()
        answer('unfollowed')
      } else if (data === 'wrong') {
        answer({
          element: thrown(() => animate({} as Element, { opacity: [0, 1] })),
          forward: thrown(() =>
            forwardMotion(self, { signal: new AbortController().signal }),
          ),
        })
      }
    } catch (error) {
      answer({ error: (error as Error).message })
    }
  })
} else {
  let worker: Worker
  let forwarding: AbortController
  /** What forwardMotion posted, in order. */
  const sent: unknown[] = []
  ;(window as any).motionTest = {
    start() {
      worker = new Worker('/motion.js', { type: 'module' })
    },
    /** The worker's answer to `message`. */
    ask(message: string) {
      return new Promise((done) => {
        const once = ({ data }: MessageEvent) => {
          if (!data || !('answer' in data)) return
          worker.removeEventListener('message', once)
          done(data.answer)
        }
        worker.addEventListener('message', once)
        worker.postMessage(message)
      })
    },
    forward() {
      forwarding = new AbortController()
      const counted = {
        postMessage: (message: unknown) => {
          sent.push(message)
          worker.postMessage(message)
        },
      }
      forwardMotion(counted, { signal: forwarding.signal })
    },
    stop: () => forwarding.abort(),
    sent: () => sent,
    setSpeed: (speed: number) => setSpeed(document.documentElement, speed),
    post: (message: unknown) => worker.postMessage(message),
    followOnPage: () =>
      thrown(() =>
        followMotion(self, { signal: new AbortController().signal }),
      ),
  }
}
