import { describe, expect, mock, spyOn, test } from 'bun:test'
import * as connector from './index'
import { flush, resource, signal } from './index'

/** A promise you settle by hand, to see each status. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => ((resolve = yes), (reject = no)))
  return { promise, resolve, reject }
}

const tick = () => Bun.sleep(0)

describe('resource', () => {
  test('loads, then is ready', async () => {
    const id = signal(1)
    const book = resource(id, async (id) => `book ${id}`)
    flush()
    expect(book.status.get()).toBe('loading')
    expect(book.isLoading.get()).toBe(true)
    await tick()
    expect(book.value.get()).toBe('book 1')
    expect(book.status.get()).toBe('ready')
    expect(book.hasValue.get()).toBe(true)
    book.dispose()
  })

  test('new sources drop the old value: it would be false data', async () => {
    const id = signal(1)
    const book = resource(id, async (id) => `book ${id}`)
    flush()
    await tick()
    id.set(2)
    flush()
    expect(book.status.get()).toBe('loading')
    expect(book.value.get()).toBeUndefined()
    await tick()
    expect(book.value.get()).toBe('book 2')
    book.dispose()
  })

  test('reload keeps the value while it loads again', async () => {
    let n = 0
    const book = resource(signal(1), async () => ++n)
    flush()
    await tick()
    book.reload()
    flush()
    expect(book.status.get()).toBe('reloading')
    expect(book.value.get()).toBe(1)
    await tick()
    expect(book.value.get()).toBe(2)
    book.dispose()
  })

  test('an undefined source is idle: the loader does not run', () => {
    const id = signal<number | undefined>(undefined)
    let calls = 0
    const book = resource(id, async () => ++calls)
    flush()
    expect(book.status.get()).toBe('idle')
    expect(calls).toBe(0)
    book.dispose()
  })

  test('the latest load wins, and the stale one is aborted', async () => {
    const id = signal(1)
    const loads = [deferred<string>(), deferred<string>()]
    const signals: AbortSignal[] = []
    const book = resource(id, (id, { signal }) => {
      signals.push(signal)
      return loads[id - 1]!.promise
    })
    flush()
    id.set(2)
    flush()
    expect(signals[0]!.aborted).toBe(true)
    loads[1]!.resolve('two')
    loads[0]!.resolve('one')
    await tick()
    expect(book.value.get()).toBe('two')
    book.dispose()
  })

  test('a failure is in error and goes to onError; value never throws', async () => {
    const errors: unknown[] = []
    const boom = new Error('boom')
    const book = resource(
      signal(1),
      async () => {
        throw boom
      },
      { onError: (e) => errors.push(e) },
    )
    flush()
    await tick()
    expect(book.status.get()).toBe('error')
    expect(book.error.get()).toBe(boom)
    expect(book.value.get()).toBeUndefined()
    expect(errors).toEqual([boom])
    book.dispose()
  })

  test('a failed reload keeps the last good value', async () => {
    let fail = false
    const book = resource(
      signal(1),
      async () => {
        if (fail) throw new Error('down')
        return 'ok'
      },
      { onError: () => {} },
    )
    flush()
    await tick()
    fail = true
    book.reload()
    flush()
    await tick()
    expect(book.status.get()).toBe('error')
    expect(book.value.get()).toBe('ok')
    book.dispose()
  })

  test('set is a local value and drops the load in flight', async () => {
    const load = deferred<string>()
    const book = resource(signal(1), () => load.promise)
    flush()
    book.set('mine')
    expect(book.status.get()).toBe('local')
    load.resolve('server')
    await tick()
    expect(book.value.get()).toBe('mine')
    book.update((v) => `${v}!`)
    expect(book.value.get()).toBe('mine!')
    book.dispose()
  })

  test('its own cancellation is silent', async () => {
    const id = signal(1)
    const errors: unknown[] = []
    const book = resource(
      id,
      (_, { signal }) =>
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason)),
        ),
      { onError: (e) => errors.push(e) },
    )
    flush()
    id.set(2)
    flush()
    book.dispose()
    await tick()
    expect(errors).toHaveLength(0)
  })

  test('several sources, typed by position', async () => {
    const a = signal(1)
    const b = signal('x')
    const both = resource([a, b], async ([n, s]) => `${s}${n * 2}`)
    flush()
    await tick()
    expect(both.value.get()).toBe('x2')
    both.dispose()
  })

  test('aborting its signal ends it', async () => {
    const controller = new AbortController()
    const id = signal(1)
    let calls = 0
    resource(id, async () => ++calls, { signal: controller.signal })
    flush()
    controller.abort()
    id.set(2)
    flush()
    expect(calls).toBe(1)
  })

  test('JSON sees the value', async () => {
    const book = resource(signal(1), async () => ({ title: 'Dune' }))
    flush()
    await tick()
    expect(JSON.stringify({ book })).toBe('{"book":{"title":"Dune"}}')
    book.dispose()
  })
})

describe('resource ends and errors (review)', () => {
  test('with every source defined it starts loading; the load still waits for the scheduler', () => {
    const load = mock(async () => 'x')
    const book = resource(signal(1), load)
    expect(book.status.get()).toBe('loading')
    expect(load).not.toHaveBeenCalled()
    book.dispose()
  })

  test('ended while it loads, it is idle, not loading forever', () => {
    const screen = new AbortController()
    const byDispose = resource(signal(1), () => deferred<string>().promise)
    const bySignal = resource(signal(1), () => deferred<string>().promise, {
      signal: screen.signal,
    })
    flush()
    byDispose.dispose()
    screen.abort()
    expect(byDispose.status.get()).toBe('idle')
    expect(bySignal.status.get()).toBe('idle')
  })

  test('a scheduler that throws before the first load leaves it in error, not loading forever', () => {
    const errors: unknown[] = []
    const load = mock(async () => 'x')
    const broken: connector.Scheduler = {
      schedule: () => {
        throw new Error('no frames here')
      },
    }
    const book = resource(signal(1), load, {
      scheduler: broken,
      onError: (e) => errors.push(e),
    })
    expect(errors).toHaveLength(1)
    expect(book.status.get()).toBe('error')
    expect(book.error.get()).toBe(errors[0])
    expect(load).not.toHaveBeenCalled()
    book.dispose()
  })

  test('a source that throws while a load is in flight leaves it in error, not loading forever', () => {
    const errors: unknown[] = []
    const id = signal(1)
    const book = resource(
      () => {
        if (id.get() === 2) throw new Error('no such book')
        return id.get()
      },
      (_, { signal }) =>
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason)),
        ),
      { scheduler: connector.sync, onError: (e) => errors.push(e) },
    )
    expect(book.status.get()).toBe('loading')
    id.set(2)
    expect(errors).toHaveLength(1)
    expect(book.status.get()).toBe('error')
    expect(book.error.get()).toBe(errors[0])
  })

  test('ended by hand, it stops listening to its signal', () => {
    const page = new AbortController()
    const add = spyOn(page.signal, 'addEventListener')
    const book = resource(signal(1), async () => 'x', { signal: page.signal })
    book.dispose()
    const ownListener = add.mock.calls.find(([, fn]) => fn === book.dispose)
    expect((ownListener?.[2] as AddEventListenerOptions).signal?.aborted).toBe(
      true,
    )
  })

  test('an onError that throws is reported, not left as an unhandled rejection', async () => {
    const reported = spyOn(console, 'error').mockImplementation(() => {})
    const book = resource(
      signal(1),
      async () => {
        throw new Error('offline')
      },
      {
        onError: () => {
          throw new Error('strict logger')
        },
      },
    )
    flush()
    await tick()
    expect(reported.mock.calls.map(([e]) => (e as Error).message)).toEqual([
      'strict logger',
    ])
    reported.mockRestore()
    book.dispose()
  })

  test('Resource is a type only: resource() is the one way to make one', () => {
    // @ts-expect-error a class a function returns is exported as a type only
    connector.Resource
    expect('Resource' in connector).toBe(false)
  })
})
