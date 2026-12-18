import { describe, expect, test } from 'bun:test'
import {
  computed,
  effect,
  flush,
  lens,
  signal,
  SignalDate,
  sync,
} from './index'

interface Draft {
  title: string
  background: {
    color: string
    layers: Record<string, { enabled: boolean; speed: number }>
  }
  tags: string[]
}

const draft = () =>
  signal<Draft>({
    title: 'Candle',
    background: {
      color: 'navy',
      layers: {
        sky: { enabled: true, speed: 0.2 },
        hills: { enabled: false, speed: 0.5 },
      },
    },
    tags: ['night'],
  })

describe('lens by keys', () => {
  test('get reads the part the keys lead to', () => {
    const source = draft()
    const name: string = 'sky' // a key known only at run time, as a form's: the annotation is what is tested
    expect(lens(source, 'background', 'layers', name, 'enabled').get()).toBe(
      true,
    )
    expect(lens(source, 'title').get()).toBe('Candle')
    expect(lens(source, 'tags', 0).get()).toBe('night')
  })

  test('set replaces the source with a changed copy: the old value is untouched, the rest kept', () => {
    const source = draft()
    const before = source.get()
    lens(source, 'background', 'layers', 'hills', 'enabled').set(true)
    const after = source.get()
    expect(after).not.toBe(before)
    expect(before.background.layers.hills!.enabled).toBe(false)
    expect(after.background.layers.hills!.enabled).toBe(true)
    expect(after.background.layers.sky).toEqual({ enabled: true, speed: 0.2 })
    expect(after.title).toBe('Candle')
  })

  test('reading it is reading the source: a computed and an effect follow it', () => {
    const source = draft()
    const color = lens(source, 'background', 'color')
    const shout = computed(() => color.get().toUpperCase())
    const seen: string[] = []
    effect(() => void seen.push(color.get()), { scheduler: sync })
    expect(shout.get()).toBe('NAVY')
    color.set('black')
    expect(shout.get()).toBe('BLACK')
    expect(seen).toEqual(['navy', 'black'])
  })

  test("set doesn't make an effect depend on the source: only what the effect reads does", () => {
    const source = draft()
    const other = signal(0)
    let runs = 0
    effect(
      () => {
        runs++
        lens(source, 'title').set(`run ${other.get()}`)
      },
      { scheduler: sync },
    )
    lens(source, 'background', 'color').set('black') // the effect didn't read it
    flush()
    expect(runs).toBe(1)
    other.set(1)
    expect(runs).toBe(2)
  })

  test('set to the value it already has changes nothing, as a signal’s own set', () => {
    const source = draft()
    const before = source.get()
    let runs = 0
    effect(() => void (runs++, source.get()), { scheduler: sync })
    lens(source, 'background', 'layers', 'sky', 'enabled').set(true)
    expect(source.get()).toBe(before)
    expect(runs).toBe(1)
  })

  test('a lens of a lens reads and writes through both', () => {
    const source = draft()
    const sky = lens(source, 'background', 'layers', 'sky')
    const speed = lens(sky, 'speed')
    speed.set(0.3)
    expect(source.get().background.layers.sky!.speed).toBe(0.3)
  })

  test('a value that is not plain data throws: structuredClone copies it', () => {
    const source = signal({ run: () => 1, n: 1 })
    expect(() => lens(source, 'n').set(2)).toThrow()
  })

  test("a key the value doesn't have on the way, or __proto__, constructor or prototype, throws: it never reaches Object's prototype", () => {
    const source = draft()
    const name: string = '__proto__' // from outside: a URL, a name typed in
    expect(() =>
      lens(source, 'background', 'layers', name, 'enabled').set(false),
    ).toThrow(
      'connector: lens: "__proto__" in background.layers.__proto__ is not a key of the value there',
    )
    expect(({} as { enabled?: boolean }).enabled).toBeUndefined()
    const missing: string = 'stars'
    expect(() =>
      lens(source, 'background', 'layers', missing, 'enabled').get(),
    ).toThrow(
      'connector: lens: "stars" in background.layers.stars is not a key of the value there',
    )
    const draftWith = signal<Record<string, number>>({ a: 1 })
    expect(() => lens(draftWith, 'constructor').set(2)).toThrow(
      'connector: lens: "constructor" in constructor is not a key of the value there',
    )
  })

  test('a class instance in the value throws on set, saying where: a copy would lose its methods', () => {
    class Point {
      constructor(readonly x: number) {}
      len() {
        return Math.abs(this.x)
      }
    }
    const source = signal({ at: { p: new Point(1) }, n: 1 })
    expect(() => lens(source, 'n').set(2)).toThrow(
      "connector: lens: at.p is a Point; a copy would lose its methods: keep plain data in a lens's source",
    )
    expect(source.get().at.p.len()).toBe(1)
  })
})

describe('lens by read and write', () => {
  test('read gives the part; write changes a copy, which replaces the source', () => {
    const source = draft()
    const before = source.get()
    const enabled = lens(
      source,
      (d) =>
        Object.keys(d.background.layers).filter(
          (k) => d.background.layers[k]!.enabled,
        ),
      (copy, names: string[]) => {
        for (const [name, layer] of Object.entries(copy.background.layers))
          layer.enabled = names.includes(name)
      },
    )
    expect(enabled.get()).toEqual(['sky'])
    enabled.set(['hills'])
    expect(source.get().background.layers.hills!.enabled).toBe(true)
    expect(source.get().background.layers.sky!.enabled).toBe(false)
    expect(before.background.layers.sky!.enabled).toBe(true)
  })
})

describe('lens types', () => {
  test('each key is checked against the value it leads into; the part has its type', () => {
    const source = draft()
    const call = () => {
      const enabled: boolean = lens(
        source,
        'background',
        'layers',
        'sky',
        'enabled',
      ).get()
      // @ts-expect-error a key the value doesn't have
      lens(source, 'background', 'colour')
      // @ts-expect-error the part is a boolean, not a string
      lens(source, 'background', 'layers', 'sky', 'enabled').set('yes')
      const title = (d: Draft) => d.title
      const numbered = (copy: Draft, v: number) => void (copy.title = `${v}`)
      // @ts-expect-error write takes the type read gives
      lens(source, title, numbered)
      return enabled
    }
    expect(call).toBeFunction()
  })
})

describe('lens and classes it would lose (review)', () => {
  test('a SignalDate in the value throws on set: a copy would be a plain Date', () => {
    const s = signal({ when: new SignalDate(0), title: 'a' })
    expect(() => lens(s, 'title').set('b')).toThrow('when is a SignalDate')
  })

  test('a DOMException in the value is kept: structuredClone copies it as one', () => {
    const s = signal({
      error: new DOMException('x', 'AbortError'),
      status: 'a',
    })
    lens(s, 'status').set('b')
    expect(s.get().error).toBeInstanceOf(DOMException)
  })

  test('a class instance as a Map key throws too', () => {
    class Key {}
    const s = signal({ m: new Map([[new Key(), 1]]), title: 'a' })
    expect(() => lens(s, 'title').set('b')).toThrow('a key of m is a Key')
  })
})
