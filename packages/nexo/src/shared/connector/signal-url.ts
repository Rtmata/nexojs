import { batch } from './batch'
import { ensureOutsideComputed, signal, type Signal } from './signal'
import { untrack } from './source'

type ParamsInit = ConstructorParameters<typeof URLSearchParams>[0]

/**
 * How a `SignalURL` and its params keep each other in step, keyed by symbols
 * this file keeps: called from outside, they would put the two out of step.
 */
const PARAMS_WRITTEN = Symbol('paramsWritten')
const REPLACE = Symbol('replace')
const PART_WRITTEN = Symbol('partWritten')

/**
 * A real `URLSearchParams` (`fetch` sends it as a form) whose reads are
 * tracked: one plain signal holds its text, every write sets it again.
 *
 *   const query = new SignalURLSearchParams('?page=1')
 *   effect(() => load(query.get('page')))
 *   query.set('page', '2')
 */
export class SignalURLSearchParams extends URLSearchParams {
  /** For `SignalURL`: told when these params change. */
  [PARAMS_WRITTEN]: (search: string) => void = () => {}
  private readonly text: Signal<string>

  constructor(init?: ParamsInit) {
    super(init)
    this.text = signal(super.toString())
  }

  override get size(): number {
    this.text.get()
    return super.size
  }

  override get(name: string): string | null {
    this.text.get()
    return super.get(name)
  }

  override getAll(name: string): string[] {
    this.text.get()
    return super.getAll(name)
  }

  override has(name: string, value?: string): boolean {
    this.text.get()
    return super.has(name, value)
  }

  override toString(): string {
    return this.text.get()
  }

  override forEach(
    fn: (value: string, key: string, parent: URLSearchParams) => void,
  ): void {
    this.text.get()
    super.forEach(fn)
  }

  override keys(): URLSearchParamsIterator<string> {
    this.text.get()
    return super.keys()
  }

  override values(): URLSearchParamsIterator<string> {
    this.text.get()
    return super.values()
  }

  override entries(): URLSearchParamsIterator<[string, string]> {
    this.text.get()
    return super.entries()
  }

  override [Symbol.iterator](): URLSearchParamsIterator<[string, string]> {
    return this.entries()
  }

  override append(name: string, value: string): void {
    ensureOutsideComputed('a SignalURLSearchParams')
    super.append(name, value)
    this.wrote()
  }

  override delete(name: string, value?: string): void {
    ensureOutsideComputed('a SignalURLSearchParams')
    super.delete(name, value)
    this.wrote()
  }

  override set(name: string, value: string): void {
    ensureOutsideComputed('a SignalURLSearchParams')
    super.set(name, value)
    this.wrote()
  }

  override sort(): void {
    ensureOutsideComputed('a SignalURLSearchParams')
    super.sort()
    this.wrote()
  }

  /** For `SignalURL`: its search changed, so these become that search. */
  [REPLACE](search: string): void {
    for (const name of [...super.keys()]) super.delete(name)
    for (const [name, value] of new URLSearchParams(search))
      super.append(name, value)
    this.text.set(super.toString())
  }

  private wrote(): void {
    const text = super.toString()
    batch(() => {
      this.text.set(text)
      this[PARAMS_WRITTEN](text)
    })
  }
}

/** Every part of a URL: each read depends on its `href`, each write sets it. */
const PARTS = [
  'hash',
  'host',
  'hostname',
  'href',
  'origin',
  'password',
  'pathname',
  'port',
  'protocol',
  'search',
  'username',
] as const

/**
 * A real `URL` whose reads are tracked: one plain signal holds its `href`, and
 * its `searchParams` is a `SignalURLSearchParams` kept in step both ways.
 *
 *   const url = new SignalURL(location.href)
 *   effect(() => show(url.pathname))
 *   url.searchParams.set('page', '2')   // url.search follows
 */
export class SignalURL extends URL {
  private readonly hrefState: Signal<string>
  private readonly params: SignalURLSearchParams

  constructor(url: string | URL, base?: string | URL) {
    super(url, base)
    this.hrefState = signal(nativeGet(this, 'href'))
    this.params = new SignalURLSearchParams(nativeGet(this, 'search'))
    this.params[PARAMS_WRITTEN] = (search) => this.searchWritten(search)
  }

  override get searchParams(): SignalURLSearchParams {
    return this.params
  }

  override toString(): string {
    return this.hrefState.get()
  }

  override toJSON(): string {
    return untrack(() => this.toString())
  }

  /** A part was written: `href` and the params follow. */
  [PART_WRITTEN](): void {
    batch(() => {
      this.hrefState.set(nativeGet(this, 'href'))
      this.params[REPLACE](nativeGet(this, 'search'))
    })
  }

  private searchWritten(search: string): void {
    nativeSet(this, 'search', search)
    this.hrefState.set(nativeGet(this, 'href'))
  }
}

const parts = Object.getOwnPropertyDescriptors(URL.prototype)

function nativeGet(url: URL, part: string): string {
  return parts[part]!.get!.call(url)
}

function nativeSet(url: URL, part: string, value: string): void {
  parts[part]!.set!.call(url, value)
}

for (const part of PARTS) {
  Object.defineProperty(SignalURL.prototype, part, {
    get(this: SignalURL) {
      this.toString()
      return nativeGet(this, part)
    },
    set: parts[part]!.set && writePart(part),
    configurable: true,
  })
}

function writePart(part: string) {
  return function (this: SignalURL, value: string) {
    ensureOutsideComputed('a SignalURL')
    nativeSet(this, part, value)
    this[PART_WRITTEN]()
  }
}
