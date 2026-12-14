import { cssName, movesThings, type Reduce } from '../../shared/theater/reduce'

/** WAAPI's two keyframe formats: by property, or a list of frames. */
export type Keyframes = PropertyIndexedKeyframes | Keyframe[]

/** Keys of a frame that are not properties. */
const NOT_PROPERTIES = new Set(['offset', 'easing', 'composite'])

/** What runs, and what jumps straight to its end. */
export interface Split {
  keyframes: Keyframes
  jumps: Map<string, string>
}

/**
 * Under reduced motion, takes out what jumps: with the default rule,
 * the properties that move (WCAG 2.3.3); with `'jump'`, all of them.
 * `reduced` is the visitor's preference, read by the caller.
 *
 *   splitForReduce({ opacity: [0, 1], translate: ['0 24px', '0 0'] }, undefined, true)
 *   // runs { opacity: [0, 1] }; jumps translate to '0 0'
 */
export function splitForReduce(
  keyframes: Keyframes,
  reduce: Reduce | undefined,
  reduced: boolean,
): Split {
  if (!reduced || reduce === false) return { keyframes, jumps: new Map() }
  const jumping = (property: string) =>
    reduce === 'jump' || movesThings(property, valuesOf(keyframes, property))
  return {
    keyframes: without(keyframes, jumping),
    jumps: finalsOf(keyframes, jumping),
  }
}

/** Every property the keyframes animate. */
export function propertiesOf(keyframes: Keyframes): string[] {
  const frames = Array.isArray(keyframes) ? keyframes : [keyframes]
  const names = frames.flatMap((frame) => Object.keys(frame))
  return [...new Set(names)].filter((name) => !NOT_PROPERTIES.has(name))
}

function valuesOf(keyframes: Keyframes, property: string): unknown[] {
  if (!Array.isArray(keyframes)) return [keyframes[property]].flat()
  return keyframes.map((frame) => frame[property]).filter((v) => v != null)
}

/** The value each property ends at: the last one it is given. */
function finalsOf(
  keyframes: Keyframes,
  picked: (p: string) => boolean,
): Map<string, string> {
  const finals = propertiesOf(keyframes)
    .filter(picked)
    .map((property) => {
      const values = valuesOf(keyframes, property)
      return [property, String(values.at(-1))] as const
    })
  return new Map(finals)
}

/** The keyframes without the properties `dropped` says; `offset`, `easing` and `composite` always stay (they are no properties). */
export function without(
  keyframes: Keyframes,
  dropped: (p: string) => boolean,
): Keyframes {
  const keep = (frame: object) =>
    Object.fromEntries(
      Object.entries(frame).filter(
        ([key]) => NOT_PROPERTIES.has(key) || !dropped(key),
      ),
    )
  return Array.isArray(keyframes) ? keyframes.map(keep) : keep(keyframes)
}

/** Writes `jumps` inline, in CSS names (WAAPI names are camelCase). */
export function applyJumps(el: Element, jumps: Map<string, string>): void {
  const style = (el as HTMLElement).style
  for (const [property, value] of jumps)
    style.setProperty(cssName(property), value)
}

/**
 * One frame of one property: its value, where it sits (0 to 1, the
 * offset WAAPI works out when none is given), and the frame's own easing
 * and composite when it has them.
 */
export interface PropertyFrame {
  value: string | number
  offset: number
  easing?: string
  composite?: CompositeOperationOrAuto
}

/**
 * The frames that give `property` a value, placed as WAAPI places them:
 * a lone frame at 1 (where to go, from what is under it); otherwise the
 * first at 0, the last at 1, and frames with no offset spread evenly
 * between the ones that have one.
 *
 *   framesOf({ opacity: [0, 1] }, 'opacity')
 *   // [{ value: 0, offset: 0 }, { value: 1, offset: 1 }]
 */
export function framesOf(
  keyframes: Keyframes,
  property: string,
): PropertyFrame[] {
  if (!Array.isArray(keyframes)) {
    const values = [keyframes[property]].flat().filter((v) => v != null)
    const offsets = [keyframes.offset].flat()
    const easings = [keyframes.easing].flat()
    const composites = [keyframes.composite].flat()
    const evenly = (i: number) =>
      values.length === 1 ? 1 : i / (values.length - 1)
    return values.map((value, i) =>
      frameOf(
        value as string | number,
        offsets.length === values.length
          ? (offsets[i] ?? evenly(i))
          : evenly(i),
        easings[i % easings.length],
        composites[i % composites.length],
      ),
    )
  }
  const offsets = spread(keyframes.map((frame) => frame.offset ?? null))
  return keyframes.flatMap((frame, i) => {
    const value = frame[property]
    if (value == null) return []
    const { easing, composite } = frame
    return [frameOf(value as string | number, offsets[i]!, easing, composite)]
  })
}

function frameOf(
  value: string | number,
  offset: number,
  easing: string | undefined,
  composite: CompositeOperationOrAuto | undefined,
): PropertyFrame {
  const frame: PropertyFrame = { value, offset }
  if (easing != null) frame.easing = easing
  if (composite != null) frame.composite = composite
  return frame
}

/** WAAPI's computed offsets: the ends at 0 and 1, the rest evenly between given ones. */
function spread(given: (number | null)[]): number[] {
  const offsets = [...given]
  if (offsets.length === 1 && offsets[0] == null) return [1]
  if (offsets[0] == null) offsets[0] = 0
  if (offsets[offsets.length - 1] == null) offsets[offsets.length - 1] = 1
  let known = 0
  for (let i = 1; i < offsets.length; i++) {
    if (offsets[i] == null) continue
    const from = offsets[known]!
    const gap = i - known
    for (let k = 1; k < gap; k++)
      offsets[known + k] = from + ((offsets[i]! - from) * k) / gap
    known = i
  }
  return offsets as number[]
}

/** A part playing one property: its frames and its composite. */
export interface PropertyTurn {
  frames: PropertyFrame[]
  composite: CompositeOperation
}

/**
 * One property played by several parts in turn, as one list of frames.
 * Part `j` has positions `2j` to `2j + 1`; from `2j + 1` to the next
 * part's `2j + 2` its last value is held. A part whose frames don't start
 * at 0 (only where to go) starts from that held value, the first one from
 * what is under it; a sequence gives later ones where they start, so one
 * that begins while the one before still runs starts from where that is.
 * `place` turns a position into the frame's offset.
 *
 *   inTurn('translate', [turnA, turnB], (p) => p / 3)
 *   // A's frames over 0 to 1/3, A's end held to 2/3, B's frames over 2/3 to 1
 */
export function inTurn(
  property: string,
  turns: PropertyTurn[],
  place: (position: number) => number,
): Keyframe[] {
  const out: Keyframe[] = []
  turns.forEach((turn, j) => {
    const before = turns[j - 1]
    if (before) {
      // held until this part starts; the two frames at one offset are a jump
      out.push({
        [property]: before.frames.at(-1)!.value,
        offset: place(2 * j),
        composite: before.composite,
      })
    }
    for (const frame of turn.frames) {
      out.push({
        [property]: frame.value,
        offset: place(2 * j + frame.offset),
        easing: frame.easing ?? 'linear',
        composite: frame.composite ?? turn.composite,
      })
    }
  })
  return out
}
