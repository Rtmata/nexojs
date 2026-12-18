import type { Writable } from './signal'
import { untrack } from './source'

/**
 * One part of a signal's value as a `Writable` of its own, for a form or
 * a `bind:` that edits a field deep inside a draft. Explicit, not a
 * proxy: it reads the part out of the source's value, and writes it by
 * replacing that value with a changed copy (`structuredClone`, so plain
 * data only), which notifies as any new value does. Two forms of one
 * thing: the keys that lead to the part, each checked by TypeScript
 * against the value it leads into; or `read` and `write` of your own,
 * where `write` changes the copy it is given.
 *
 *   const sky = lens(draft, 'background', 'layers', name, 'enabled') // Writable<boolean>
 *   <input type="checkbox" bind:checked={sky} />
 *   const year = lens(draft, (d) => d.date.slice(0, 4), (copy, y) => { copy.date = y + copy.date.slice(4) })
 */
export function lens<T, Part>(
  source: Writable<T>,
  read: (value: T) => Part,
  write: (copy: T, part: Part) => void,
): Writable<Part>
export function lens<T, A extends keyof T>(
  source: Writable<T>,
  a: A,
): Writable<T[A]>
export function lens<T, A extends keyof T, B extends keyof T[A]>(
  source: Writable<T>,
  a: A,
  b: B,
): Writable<T[A][B]>
export function lens<
  T,
  A extends keyof T,
  B extends keyof T[A],
  C extends keyof T[A][B],
>(source: Writable<T>, a: A, b: B, c: C): Writable<T[A][B][C]>
export function lens<
  T,
  A extends keyof T,
  B extends keyof T[A],
  C extends keyof T[A][B],
  D extends keyof T[A][B][C],
>(source: Writable<T>, a: A, b: B, c: C, d: D): Writable<T[A][B][C][D]>
export function lens<
  T,
  A extends keyof T,
  B extends keyof T[A],
  C extends keyof T[A][B],
  D extends keyof T[A][B][C],
  E extends keyof T[A][B][C][D],
>(source: Writable<T>, a: A, b: B, c: C, d: D, e: E): Writable<T[A][B][C][D][E]>
export function lens(
  source: Writable<any>,
  ...readWriteOrKeys: unknown[]
): Writable<unknown> {
  const { read, write } =
    typeof readWriteOrKeys[0] === 'function'
      ? {
          read: readWriteOrKeys[0] as (value: any) => unknown,
          write: readWriteOrKeys[1] as (copy: any, part: unknown) => void,
        }
      : keyPathLens(readWriteOrKeys as PropertyKey[])
  return {
    get: () => read(source.get()),
    set: (part) => {
      // A write isn't a read: an effect that sets doesn't depend on the source.
      const value = untrack(() => source.get())
      // As a signal's own set: the same value changes nothing.
      if (Object.is(read(value), part)) return
      // A copy would keep no class's methods, and say nothing.
      plainOnly(value, '')
      const copy = structuredClone(value)
      write(copy, part)
      source.set(copy)
    },
  }
}

/**
 * The keys' own read and write: down to the part, and into its parent. Each
 * key on the way must be the value's own, so none reaches a prototype.
 */
function keyPathLens(keys: PropertyKey[]) {
  const down = (value: any, path: PropertyKey[]) =>
    path.reduce((part, key, i) => {
      if (Object.hasOwn(Object(part), key)) return part[key]
      // Only the lens's final key may be missing (a field the write adds); parents must exist.
      const isFinalKey = i === keys.length - 1
      if (isFinalKey && !PROTOTYPE_KEYS.has(key)) return undefined
      const where = keys
        .slice(0, i + 1)
        .map(String)
        .join('.')
      throw new Error(
        `connector: lens: "${String(key)}" in ${where} is not a key of the value there`,
      )
    }, value)
  return {
    read: (value: any) => down(value, keys),
    // Reading down to the parent first, on the same value, has already thrown for a key that can't be.
    write: (copy: any, part: unknown) => {
      down(copy, keys.slice(0, -1))[keys.at(-1)!] = part
    },
  }
}

/** Keys that lead into a prototype unless the value has them as its own. */
const PROTOTYPE_KEYS = new Set<PropertyKey>([
  '__proto__',
  'constructor',
  'prototype',
])

/** What structuredClone copies as it is: plain objects and arrays, and these. */
const CLONED = [
  Date,
  RegExp,
  Map,
  Set,
  ArrayBuffer,
  DataView,
  Error,
  EvalError,
  RangeError,
  ReferenceError,
  SyntaxError,
  TypeError,
  URIError,
  ...(typeof DOMException !== 'undefined' ? [DOMException] : []),
]

/**
 * Throws, naming where, if `value` holds an instance of a class of your
 * own: structuredClone would copy it as a plain object, its methods gone,
 * without a word. Functions it refuses itself.
 */
function plainOnly(
  value: unknown,
  path: string,
  seen = new Set<object>(),
): void {
  if (typeof value !== 'object' || value === null || seen.has(value)) return
  seen.add(value)
  const proto = Object.getPrototypeOf(value)
  // The exact prototype for the cloned types: a subclass (a SignalDate is a Date) would come back as its parent.
  const builtIn =
    proto === null ||
    proto === Object.prototype ||
    Array.isArray(value) ||
    ArrayBuffer.isView(value) ||
    CLONED.some((type) => proto === type.prototype) ||
    (typeof Blob !== 'undefined' && value instanceof Blob)
  if (!builtIn)
    throw new Error(
      `connector: lens: ${path || 'the value'} is a ${proto.constructor?.name ?? 'class instance'}; a copy would lose its methods: keep plain data in a lens's source`,
    )
  const at = (key: string) => (path ? `${path}.${key}` : key)
  if (value instanceof Map)
    for (const [key, item] of value) {
      plainOnly(key, `a key of ${path || 'the value'}`, seen)
      plainOnly(item, at(String(key)), seen)
    }
  else if (value instanceof Set)
    for (const item of value) plainOnly(item, path, seen)
  else
    for (const [key, item] of Object.entries(value))
      plainOnly(item, at(key), seen)
}
