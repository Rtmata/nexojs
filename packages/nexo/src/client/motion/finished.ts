import { untilAborted } from '../settle/abort'
import { ending, settled } from '../settle/settle'

export interface FinishedOptions {
  /** Only this CSS animation (`animation-name`) or transition (its property). */
  name?: string
  /** Its descendants' animations too. */
  subtree?: boolean
  /** Stops waiting; the promise then resolves (nothing more to wait for). */
  signal?: AbortSignal
}

/** The CSS animation's name or the transition's property; WAAPI ones have neither. */
function nameOf(animation: Animation): string | undefined {
  if (animation instanceof CSSAnimation) return animation.animationName
  if (animation instanceof CSSTransition) return animation.transitionProperty
  return undefined
}

/**
 * Waits for an element's animations — CSS and WAAPI — to end: all
 * of them, or the one `name`d. A cancelled animation counts as ended, and
 * the wait follows each one's real pace (a reversed or slowed one takes
 * longer). The one `name`d is waited for until it really ends, however
 * long, plus 500 ms in case the page paused it; if it is endless it is let
 * go after 4 s. Unnamed, an endless one is not waited for (a spinner is no
 * exit), and the finite ones are let go after the longest left plus
 * 500 ms but never after more than 4 s, so a long decoration never holds
 * an exit or a navigation. With nothing to wait for (reduced motion
 * removed it) it resolves at once.
 *
 *   await finished(page, { name: 'page-turn', signal })
 */
export function finished(
  el: Element,
  options: FinishedOptions = {},
): Promise<void> {
  const all = el.getAnimations({ subtree: options.subtree ?? false })
  const named = Boolean(options.name)
  const animations = named
    ? all.filter((a) => nameOf(a) === options.name)
    : ending(all)
  const done = settled(animations, { capped: !named }) ?? Promise.resolve()
  return untilAborted(done, options.signal)
}
