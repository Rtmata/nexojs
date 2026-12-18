import { ensureOutsideComputed, signal, type Signal } from './signal'
import { untrack } from './source'

/** Every method that reads the date: each one depends on its time. */
const READS = [
  'getDate',
  'getDay',
  'getFullYear',
  'getHours',
  'getMilliseconds',
  'getMinutes',
  'getMonth',
  'getSeconds',
  'getTime',
  'getTimezoneOffset',
  'getUTCDate',
  'getUTCDay',
  'getUTCFullYear',
  'getUTCHours',
  'getUTCMilliseconds',
  'getUTCMinutes',
  'getUTCMonth',
  'getUTCSeconds',
  'toDateString',
  'toISOString',
  'toLocaleDateString',
  'toLocaleString',
  'toLocaleTimeString',
  'toString',
  'toTimeString',
  'toUTCString',
  'valueOf',
] as const

/** Every method that changes it: each one writes its time. */
const WRITES = [
  'setDate',
  'setFullYear',
  'setHours',
  'setMilliseconds',
  'setMinutes',
  'setMonth',
  'setSeconds',
  'setTime',
  'setUTCDate',
  'setUTCFullYear',
  'setUTCHours',
  'setUTCMilliseconds',
  'setUTCMinutes',
  'setUTCMonth',
  'setUTCSeconds',
] as const

type DateArgs = [] | [value: number | string | Date] | number[]

const native = Date.prototype as unknown as Record<PropertyKey, Function>

/**
 * A real `Date` (`instanceof Date`, works with `Intl` and `quarry`) whose reads
 * are tracked: one plain signal holds its time, every getter reads it and
 * every setter writes it (Svelte's `SvelteDate`).
 *
 *   const now = new SignalDate()
 *   effect(() => (clock.textContent = now.toLocaleTimeString()))
 *   setInterval(() => now.setTime(Date.now()), 1000)
 */
export class SignalDate extends Date {
  readonly #time: Signal<number>

  constructor(...args: DateArgs) {
    super(...(args as []))
    this.#time = signal(super.getTime())
  }

  /** What JSON can hold, untracked like every `toJSON`. */
  override toJSON(): string {
    return untrack(() => super.toJSON())
  }

  // the date's methods, made inside the class: only code here reaches #time
  static {
    const define = (name: PropertyKey, method: Function): void => {
      Object.defineProperty(this.prototype, name, {
        value: method,
        writable: true,
        configurable: true,
      })
    }
    const reads: PropertyKey[] = [...READS, Symbol.toPrimitive] // `+date`, `${date}`
    for (const name of reads) {
      define(name, function (this: SignalDate, ...args: unknown[]) {
        this.#time.get()
        return native[name]!.apply(this, args)
      })
    }
    for (const name of WRITES) {
      define(name, function (this: SignalDate, ...args: unknown[]) {
        ensureOutsideComputed('a SignalDate')
        const time = native[name]!.apply(this, args) as number
        this.#time.set(time)
        return time
      })
    }
  }
}
