import { describe, expect, test } from 'bun:test'
import { render } from '../../shared/omino/render'
import { attach, emit, panel, registry } from './index'
import * as param from './pieces/params'

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

const gallery = panel({
  params: {
    start: param.number(0),
    loop: param.boolean(),
    shots: param.json([], isStrings),
    side: param.oneOf(['left', 'right'], 'left'),
  },
})
const tabs = panel({ params: { open: param.number(0) } })
const panels = registry({ gallery, tabs })

describe('typed server markup', () => {
  test('one panel: data-panel and each param by its own parser', () => {
    expect(
      panels.markup({
        gallery: {
          start: 2,
          loop: true,
          shots: ['a'],
          side: 'right',
        },
      }),
    ).toEqual({
      'data-panel': 'gallery',
      'data-gallery-start': '2',
      'data-gallery-loop': true,
      'data-gallery-shots': '["a"]',
      'data-gallery-side': 'right',
    })
  })

  test('a false boolean is left out; nothing given is just the name', () => {
    expect(panels.markup({ gallery: { loop: false } })).toEqual({
      'data-panel': 'gallery',
    })
    expect(panels.markup({ tabs: {} })).toEqual({ 'data-panel': 'tabs' })
  })

  test('several panels on one element', () => {
    expect(panels.markup({ gallery: { start: 1 }, tabs: { open: 2 } })).toEqual(
      {
        'data-panel': 'gallery tabs',
        'data-gallery-start': '1',
        'data-tabs-open': '2',
      },
    )
  })

  test('the server renders it', async () => {
    const response = await render(
      <section {...panels.markup({ gallery: { start: 2, loop: true } })} />,
    )
    expect(await response.text()).toBe(
      '<!doctype html><section data-panel="gallery" data-gallery-start="2" data-gallery-loop></section>',
    )
  })

  test('types: a wrong name or a wrong value is a compile error (never run)', () => {
    const check = () => {
      // @ts-expect-error no panel named "galery"
      panels.markup({ galery: {} })
      // @ts-expect-error start is a number
      panels.markup({ gallery: { start: 'two' } })
      // @ts-expect-error tabs has no "start"
      panels.markup({ tabs: { start: 1 } })
    }
    expect(typeof check).toBe('function')
  })
})

describe('values that are not given', () => {
  test('an undefined value writes nothing, never the text "undefined"', () => {
    const panels = registry({
      gallery: panel({ params: { start: param.number(0) } }),
    })
    expect(panels.markup({ gallery: { start: undefined } })).toEqual({
      'data-panel': 'gallery',
    })
  })
})

describe('panels that are not given', () => {
  test('a panel whose value is undefined is not named', () => {
    expect(panels.markup({ gallery: {}, tabs: undefined })).toEqual({
      'data-panel': 'gallery',
    })
  })
})

describe('panel types', () => {
  test('a ctx needs the connect that makes it; no type-only fields (never run)', () => {
    const check = () => {
      // @ts-expect-error a declared ctx without connect: nothing would make it
      panel<{}, { count: number }>({
        events: { click: (_e: Event, ctx: { count: number }) => ctx.count++ },
      })
      // @ts-expect-error schema was a type-only field, always undefined at runtime
      gallery.schema
      // @ts-expect-error ctx was a type-only field, always undefined at runtime
      gallery.ctx
    }
    expect(typeof check).toBe('function')
  })

  test("each handler gets its event's own type, by the name in its key (never run)", () => {
    const check = () => {
      panel({
        connect: () => ({ count: 0 }),
        events: {
          'keydown .item': (event, ctx) => event.key.length + ctx.count,
          toggle: (event) => event.newState,
          'toast:dismiss': (event) => event.detail.reason,
          'carousel:change': (event) => event.detail.index,
          'my-own .thing': (event) => event.type, // a name no map knows: Event
          // @ts-expect-error mouseenter is a MouseEvent, which has no pointerType
          mouseenter: (event) => event.pointerType,
        },
      })
    }
    expect(typeof check).toBe('function')
  })

  test('emit takes a declared name and its own detail only (never run)', () => {
    const check = (el: Element) => {
      emit(el, 'carousel:change', { index: 2 })
      emit(el, 'decode:done', null)
      // @ts-expect-error index is a number
      emit(el, 'carousel:change', { index: 'two' })
      // @ts-expect-error no event of that name is declared
      emit(el, 'carousel:gone', null)
      // @ts-expect-error click is the platform's, not a CustomEvent to emit
      emit(el, 'click', null)
    }
    expect(typeof check).toBe('function')
  })
})

describe('numbers that are not numbers', () => {
  test('a non-finite number is left out, so the fallback applies', () => {
    const panels = registry({
      splitter: panel({ params: { max: param.number(Infinity) } }),
    })
    expect(panels.markup({ splitter: { max: Infinity } })).toEqual({
      'data-panel': 'splitter',
    })
  })
})

describe('one way to connect', () => {
  test('attach takes a registry(), not a plain object', () => {
    const gallery = panel({})
    expect(() =>
      attach({} as Element, { gallery } as never, {
        signal: new AbortController().signal,
      }),
    ).toThrow(
      'panel: attach takes the registry the markup names: attach(root, registry({ gallery, tabs }), { signal })',
    )
  })

  test("what attach and registry use inside isn't on a panel's public shape", () => {
    const gallery = panel({})
    // @ts-expect-error — internal now
    expect(gallery.fromMarkup).toBeUndefined()
    // @ts-expect-error — internal now
    expect(gallery.options).toBeUndefined()
  })
})
