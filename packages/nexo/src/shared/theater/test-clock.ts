/**
 * What `testClock` needs from a Playwright page: its clock, init scripts
 * and `evaluate`. Written as a shape, so theater never imports Playwright.
 */
export interface ClockPage {
  clock: {
    install(options: { time: number }): Promise<void>
    pauseAt(time: number): Promise<void>
    runFor(ms: number): Promise<void>
  }
  addInitScript(script: { content: string }): Promise<unknown>
  /** An expression, or a function and its argument: Playwright's own `evaluate`, which runs outside the page's CSP. */
  evaluate<R>(expression: string): Promise<R>
  evaluate<R, A>(fn: (arg: A) => R, arg: A): Promise<R>
}

/** One 60 Hz frame: how finely `advance` steps. */
const FRAME_MS = 16

/**
 * How far behind its pause point Playwright's clock is installed. Once
 * installed it follows real time until paused, and pausing at a time it
 * has already passed throws; an hour is longer than any test takes to get
 * from one call to the other.
 */
const INSTALLED_BEFORE_PAUSE_MS = 60 * 60 * 1000

/**
 * The page's half of the clock. It runs in the page, sent there as its
 * own source text, so it may use nothing outside itself. It wraps what the
 * page uses to pause, resume and seek an animation, to tell the page's
 * intent from its own steps: what the page paused stays paused, what it
 * seeked or finished stays where it put it, and everything else moves on,
 * held paused in between so only `advance` moves it.
 */
class PageClock {
  /** What the page last asked of an animation, when it paused or played it itself. */
  private readonly intents = new WeakMap<Animation, 'paused' | 'playing'>()
  private readonly times = new WeakMap<Animation, number>()
  /** When the page made an animation (the page's `performance.now()`), until its first step. */
  private readonly madeAtMs = new WeakMap<Animation, number>()
  private readonly pause = Animation.prototype.pause
  private readonly play = Animation.prototype.play
  private readonly finish = Animation.prototype.finish
  /** The platform's own `currentTime`, before the page's seeks are wrapped. */
  private readonly currentTime = Object.getOwnPropertyDescriptor(
    Animation.prototype,
    'currentTime',
  )!

  /** Wraps the page's ways to start, link, pause, resume, finish and seek (sent in by `INSTALL`). */
  watch(): void {
    this.watchAnimate()
    this.watchTimeline()
    this.watchPause()
    this.watchPlay()
    this.watchReverse()
    this.watchFinish()
    this.watchSeeks()
  }

  /**
   * A WAAPI animation is held the moment the page makes it, at its start:
   * left playing, it would run on the real timeline until the next
   * advance, and a read in between would see however much real time
   * passed. CSS animations and transitions are made by the browser's style
   * update, with no call to wrap: `advance(0)` holds those.
   */
  private watchAnimate(): void {
    const clock = this
    const { animate } = Element.prototype
    Element.prototype.animate = function (
      this: Element,
      ...args: Parameters<Element['animate']>
    ) {
      const animation = animate.apply(this, args)
      clock.hold(animation)
      clock.madeAtMs.set(animation, performance.now())
      return animation
    }
  }

  /**
   * An animation the page hands to a scroll or view timeline is the
   * scroll's from then on: the hold it got when it was made is let go, or
   * it would stay at its start whatever the page scrolls.
   */
  private watchTimeline(): void {
    const clock = this
    const timeline = Object.getOwnPropertyDescriptor(
      Animation.prototype,
      'timeline',
    )!
    Object.defineProperty(Animation.prototype, 'timeline', {
      ...timeline,
      set(this: Animation, next: AnimationTimeline | null) {
        timeline.set!.call(this, next)
        if (!clock.isOnClock(this) && clock.intents.get(this) !== 'paused')
          clock.play.call(this)
      },
    })
  }

  private watchPause(): void {
    const clock = this
    Animation.prototype.pause = function (this: Animation) {
      clock.intents.set(this, 'paused')
      clock.pause.call(this)
    }
  }

  /** `play` resumes on the document's real timeline: held at once, or the real time until the next advance would count. */
  private watchPlay(): void {
    const clock = this
    Animation.prototype.play = function (this: Animation) {
      clock.intents.set(this, 'playing')
      clock.play.call(this)
      clock.hold(this)
    }
  }

  /**
   * `reverse` resumes a paused animation too. WAAPI applies its new rate
   * on the next frame; under this clock time moves in steps, so the rate
   * is set at once (setting `playbackRate` keeps the current time).
   */
  private watchReverse(): void {
    const clock = this
    const { reverse } = Animation.prototype
    Animation.prototype.reverse = function (this: Animation) {
      const rate = -this.playbackRate
      clock.intents.set(this, 'playing')
      reverse.call(this)
      this.playbackRate = rate
      clock.hold(this)
    }
  }

  /**
   * A page's `finish` is where the clock goes on from. Not held: pausing
   * would take it out of `finished` (a new, pending promise). Past its end
   * a finished animation shows its end whatever its time reads (WAAPI
   * keeps the larger of its last time and its end).
   */
  private watchFinish(): void {
    const clock = this
    Animation.prototype.finish = function (this: Animation) {
      clock.finish.call(this)
      clock.times.set(this, Number(this.currentTime ?? 0))
    }
  }

  /** A page's seeks, held there like `play`, as the real timeline would carry them on. */
  private watchSeeks(): void {
    const clock = this
    Object.defineProperty(Animation.prototype, 'currentTime', {
      ...this.currentTime,
      set(this: Animation, time: CSSNumberish | null) {
        clock.seekTo(this, time)
        clock.hold(this)
      },
    })
  }

  private seekTo(animation: Animation, time: CSSNumberish | null): void {
    this.currentTime.set!.call(animation, time)
  }

  /**
   * Only an animation on the document's own timeline runs on time. One on
   * a scroll or view timeline moves with the scroll, and its times are
   * percentages: seeking it in ms would throw.
   */
  private isOnClock(animation: Animation): boolean {
    return animation.timeline === document.timeline
  }

  /** Paused by the clock where it is now, and remembered there. */
  private hold(animation: Animation): void {
    if (!this.isOnClock(animation)) return
    this.pause.call(animation)
    this.times.set(animation, Number(animation.currentTime ?? 0))
  }

  /**
   * Every element animation (WAAPI and CSS) `ms` on. One a timer made
   * partway through this step moves only from then on: the page's
   * clock already stands at the step's end.
   */
  seek(ms: number): void {
    const now = performance.now()
    for (const animation of document.getAnimations()) {
      if (!this.isOnClock(animation)) continue
      const madeAtMs = this.madeAtMs.get(animation)
      this.madeAtMs.delete(animation)
      this.step(
        animation,
        madeAtMs === undefined ? ms : Math.min(ms, now - madeAtMs),
      )
    }
  }

  /**
   * One animation `ms` on — unless the page paused it, or it stands still
   * (rate 0, or already finished). An animation CSS
   * pauses is held where CSS stopped it, until CSS lets it go.
   */
  private step(animation: Animation, ms: number): void {
    const intent = this.intents.get(animation)
    if (intent === 'paused' || this.standsStill(animation)) return
    if (intent !== 'playing' && this.pausedByCss(animation))
      this.hold(animation)
    else this.move(animation, ms)
  }

  /** Rate 0 (nothing to move, and `finish` would throw), or finished where it plays to: moving it would only swap its resolved `finished`. */
  private standsStill(animation: Animation): boolean {
    if (animation.playbackRate === 0) return true
    return animation.playState === 'finished'
  }

  /**
   * `animation-play-state: paused`, read from CSS every time: the clock's
   * own `pause` detaches a CSS animation from that property, so its
   * playState no longer says. A page's `play` overrides CSS, as WAAPI's.
   */
  private pausedByCss(animation: Animation): boolean {
    const target = (animation.effect as KeyframeEffect | null)?.target
    if (!(animation instanceof CSSAnimation) || !target) return false
    const pseudo = (animation.effect as KeyframeEffect).pseudoElement
    const style = getComputedStyle(target, pseudo)
    const at = style.animationName.split(', ').indexOf(animation.animationName)
    const states = style.animationPlayState.split(', ')
    return states[at % states.length] === 'paused'
  }

  /**
   * Paused at its new time — forward or backward, as its playback rate
   * says; at its end (or its start, in reverse) it finishes, so
   * `finished` resolves.
   */
  private move(animation: Animation, ms: number): void {
    const rate = animation.playbackRate
    const end = Number(animation.effect?.getComputedTiming().endTime ?? 0)
    const now = this.timeOf(animation) + ms * rate
    this.pause.call(animation)
    this.times.set(animation, now)
    if (rate > 0 ? now >= end : now <= 0) this.finish.call(animation)
    else this.seekTo(animation, now)
  }

  /**
   * Where the clock (or the page's seek) last put it. The first time it
   * is seen it starts at 0 (it began at the last moment the clock stood
   * at), so the real time it ran before is not counted; if something else
   * moved it since (its start time, its timing), that.
   */
  private timeOf(animation: Animation): number {
    const current = Number(animation.currentTime ?? 0)
    const set = this.times.get(animation)
    if (set === undefined) return animation.playbackRate < 0 ? current : 0
    return Math.abs(current - set) > 0.5 ? current : set
  }
}

/** The script that puts a PageClock in the page before its own scripts. */
const INSTALL = `window.theaterClock = new (${PageClock})(); window.theaterClock.watch()`

/** Runs in the page: resolves once a real frame was presented. */
function paintedOnce(): Promise<number> {
  return new Promise((resolve) => requestAnimationFrame(resolve))
}

/** Runs in the page: one step of the element clock. */
function seekInPage(ms: number): void {
  const clock = (window as unknown as { theaterClock?: PageClock }).theaterClock
  if (!clock) {
    throw new Error(
      'theater: call testClock(page) before page.goto() or page.setContent()',
    )
  }
  clock.seek(ms)
}

/** The clock `testClock` returns: one way to make it. */
class TestClock {
  constructor(private readonly page: ClockPage) {}

  /**
   * Moves both clocks `ms` on, a frame at a time. Even `advance(0)` takes
   * one step: it moves nothing, and holds every animation where the clock
   * stands — one it sees for the first time, at its start.
   */
  async advance(ms: number): Promise<void> {
    if (!(ms >= 0 && Number.isFinite(ms)))
      throw new RangeError(
        `theater: advance needs a finite number of ms, 0 or more, got ${ms}`,
      )
    let left = ms
    do {
      const step = Math.min(left, FRAME_MS)
      await this.page.clock.runFor(step)
      await this.page.evaluate(seekInPage, step)
      left -= step
    } while (left > 0)
  }
}

export type { TestClock }

/**
 * One clock for both of theater's engines in a browser test.
 * `advance(ms)` moves Playwright's clock — timers, `requestAnimationFrame`
 * and `performance`, so theater's frame loop — and every element
 * animation by the same amount, a frame at a time. A WAAPI animation is
 * held from the moment it is made, and every animation the clock has seen
 * stays held between advances. A CSS animation or transition is made by
 * the browser, out of the clock's sight: it runs on real time until the
 * next advance, so call `advance(0)` before reading one that just started.
 * Scroll-linked ones follow the scroll, not this clock.
 *
 * It installs Playwright's clock and the page's half on `page`: for every
 * navigation (an init script), and in the document open now, since
 * `setContent` rewrites that one without navigating. The page paints one
 * real frame first: Chrome can't capture a screenshot of a page that
 * never presented one, and once the clock holds `requestAnimationFrame`
 * nothing asks for it.
 *
 *   const clock = await testClock(page) // before page.goto / setContent
 *   await page.click('#enter-room')
 *   await clock.advance(200)
 */
export async function testClock(page: ClockPage): Promise<TestClock> {
  await page.evaluate(paintedOnce, undefined)
  // installed, Playwright's clock follows real time: paused at a time it can't have reached yet, only advance moves it
  const now = Date.now()
  await page.clock.install({ time: now - INSTALLED_BEFORE_PAUSE_MS })
  await page.clock.pauseAt(now)
  await page.addInitScript({ content: INSTALL })
  await page.evaluate(INSTALL) // an expression Playwright runs itself: no eval in the page, which its CSP may forbid
  return new TestClock(page)
}
