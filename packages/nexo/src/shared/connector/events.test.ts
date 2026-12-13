import {
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  mock,
  spyOn,
  test,
} from 'bun:test'
import {
  changed,
  computed,
  debounce,
  debouncedValue,
  event,
  flush,
  signal,
} from './index'

// Timers run on bun's fake clock: each wait is exact, however loaded the machine.
beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

describe('debounce', () => {
  test('runs the last call once calls stop', () => {
    const fn = mock((n: number) => n)
    const d = debounce(fn, 10)
    d(1)
    d(2)
    d(3)
    expect(fn).not.toHaveBeenCalled()
    jest.advanceTimersByTime(20)
    expect(fn.mock.calls).toEqual([[3]])
  })

  test('each call restarts the wait', () => {
    const fn = mock(() => {})
    const d = debounce(fn, 15)
    d()
    jest.advanceTimersByTime(10)
    d()
    jest.advanceTimersByTime(10)
    expect(fn).not.toHaveBeenCalled()
    jest.advanceTimersByTime(15)
    expect(fn).toHaveBeenCalledTimes(1)
  })

  test('leading runs the first call too', () => {
    const fn = mock((n: number) => n)
    const d = debounce(fn, 10, { leading: true })
    d(1)
    expect(fn.mock.calls).toEqual([[1]])
    d(2)
    jest.advanceTimersByTime(20)
    expect(fn.mock.calls).toEqual([[1], [2]])
  })

  test('maxWait runs it even while calls keep coming', () => {
    const fn = mock(() => {})
    const d = debounce(fn, 20, { maxWait: 30 })
    for (let i = 0; i < 5; i++) {
      d()
      jest.advanceTimersByTime(10)
    }
    expect(fn.mock.calls.length).toBeGreaterThan(0)
    d.cancel()
  })

  test('cancel, flush and pending', () => {
    const fn = mock((n: number) => n)
    const d = debounce(fn, 10)
    d(1)
    expect(d.pending.get()).toBe(true)
    d.cancel()
    expect(d.pending.get()).toBe(false)
    d(2)
    d.flush()
    expect(fn.mock.calls).toEqual([[2]])
    jest.advanceTimersByTime(20)
    expect(fn).toHaveBeenCalledTimes(1)
  })

  test('aborting its signal drops what waits and every later call', () => {
    const fn = mock(() => {})
    const controller = new AbortController()
    const d = debounce(fn, 5, { signal: controller.signal })
    d()
    controller.abort()
    d()
    jest.advanceTimersByTime(15)
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('debouncedValue', () => {
  test('follows its source once it stops changing, through computeds', () => {
    const search = signal('a')
    const upper = computed(() => search.get().toUpperCase())
    const query = debouncedValue(upper, 10)
    expect(query.get()).toBe('A')
    search.set('ab')
    search.set('abc')
    expect(query.get()).toBe('A')
    expect(query.pending.get()).toBe(true)
    jest.advanceTimersByTime(20)
    expect(query.get()).toBe('ABC')
    expect(query.pending.get()).toBe(false)
    query.dispose()
  })

  test('dispose stops it', () => {
    const s = signal(1)
    const value = debouncedValue(s, 5)
    value.dispose()
    s.set(2)
    jest.advanceTimersByTime(15)
    expect(value.get()).toBe(1)
  })
})

describe('event', () => {
  test('on, emit, off', () => {
    const saved = event<string>()
    const seen: string[] = []
    const off = saved.on((title) => seen.push(title))
    saved.emit('Dune')
    off()
    saved.emit('Emma')
    expect(seen).toEqual(['Dune'])
  })

  test('emit is a plain function', () => {
    const closed = event()
    let count = 0
    closed.on(() => count++)
    const onclose = closed.emit
    onclose()
    expect(count).toBe(1)
  })

  test('signal and once, as addEventListener', () => {
    const tick = event<number>()
    const controller = new AbortController()
    const a = mock(() => {})
    const b = mock(() => {})
    tick.on(a, { signal: controller.signal })
    tick.on(b, { once: true })
    tick.emit(1)
    controller.abort()
    tick.emit(2)
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    expect(tick.size).toBe(0)
  })

  test('a throwing listener is reported, and the rest run', () => {
    const errors: unknown[] = []
    const tick = event<number>({ onError: (e) => errors.push(e) })
    const after = mock(() => {})
    tick.on(() => {
      throw new Error('boom')
    })
    tick.on(after)
    tick.emit(1)
    expect(errors).toHaveLength(1)
    expect(after).toHaveBeenCalled()
  })

  test('the default reports with the event name', () => {
    const quiet = spyOn(console, 'error').mockImplementation(() => {})
    const tick = event<number>({ name: 'tick' })
    tick.on(() => {
      throw new Error('boom')
    })
    tick.emit(1)
    expect(quiet).toHaveBeenCalled()
    expect(tick.label).toBe('event "tick"')
    quiet.mockRestore()
  })

  test('next is a promise; aborting rejects it', async () => {
    const tick = event<number>()
    const next = tick.next()
    tick.emit(7)
    expect(await next).toBe(7)
    const controller = new AbortController()
    const waiting = tick.next({ signal: controller.signal })
    controller.abort()
    await expect(waiting).rejects.toBe(controller.signal.reason)
    expect(tick.size).toBe(0)
  })

  test('listeners pair with debounce', () => {
    const typed = event<string>()
    const seen: string[] = []
    typed.on(debounce((v: string) => seen.push(v), 10))
    typed.emit('a')
    typed.emit('ab')
    jest.advanceTimersByTime(20)
    expect(seen).toEqual(['ab'])
  })
})

describe('changed', () => {
  test('emits the new value each time the source changes', () => {
    const theme = signal('light')
    const themeChanged = event<string>()
    const seen: string[] = []
    themeChanged.on((t) => seen.push(t))
    const stop = changed(theme, themeChanged)
    theme.set('dark')
    flush()
    theme.set('sepia')
    flush()
    expect(seen).toEqual(['dark', 'sepia'])
    stop()
  })
})

describe('abort listeners leave with the listener (review)', () => {
  test('next() and on(…, { once }) remove their abort listeners when they fire', async () => {
    const tick = event<number>()
    const controller = new AbortController()
    const { signal } = controller
    const added = spyOn(signal, 'addEventListener')
    const removed = spyOn(signal, 'removeEventListener')
    const waiting = tick.next({ signal })
    tick.on(() => {}, { once: true, signal })
    tick.emit(1)
    expect(await waiting).toBe(1)
    expect(removed).toHaveBeenCalledTimes(added.mock.calls.length)
    added.mockRestore()
    removed.mockRestore()
  })
})

describe('each listener is its own (review)', () => {
  test('the same function listening twice is two listeners: each stop ends its own', () => {
    const e = event<number>()
    const fn = mock(() => {})
    const first = new AbortController()
    e.on(fn, { signal: first.signal })
    e.on(fn)
    expect(e.size).toBe(2)
    first.abort()
    e.emit(1)
    expect(fn).toHaveBeenCalledTimes(1)
  })

  test('a listener removed during an emit is not called by it', () => {
    const e = event()
    const removed = mock(() => {})
    let stopIt = () => {}
    e.on(() => stopIt())
    stopIt = e.on(removed)
    e.emit()
    expect(removed).not.toHaveBeenCalled()
  })

  test('a once listener runs once, even when a listener before it emits again', () => {
    const e = event<number>()
    const once = mock((_: number) => {})
    e.on((v) => {
      if (v === 1) e.emit(2)
    })
    e.on(once, { once: true })
    e.emit(1)
    expect(once.mock.calls).toEqual([[2]])
  })

  test('clear removes their abort listeners too', () => {
    const e = event()
    const { signal } = new AbortController()
    const removed = spyOn(signal, 'removeEventListener')
    e.on(() => {}, { signal })
    e.clear()
    expect(removed).toHaveBeenCalledTimes(1)
  })

  test('a listener whose promise rejects goes to onError', async () => {
    const onError = mock(() => {})
    const e = event({ onError })
    e.on(async () => {
      throw new Error('send failed')
    })
    e.emit()
    for (let i = 0; i < 3; i++) await null
    expect(onError).toHaveBeenCalledTimes(1)
  })
})

describe('debounce errors (review)', () => {
  test('a rejected promise is reported, as a thrown error is', async () => {
    const reported = spyOn(console, 'error').mockImplementation(() => {})
    const d = debounce(async () => {
      throw new Error('save failed')
    }, 10)
    d()
    jest.advanceTimersByTime(20)
    for (let i = 0; i < 3; i++) await null
    expect(reported).toHaveBeenCalledTimes(1)
    reported.mockRestore()
  })

  test('onError receives them instead', () => {
    const onError = mock(() => {})
    const d = debounce(
      () => {
        throw new Error('bad')
      },
      10,
      { onError },
    )
    d()
    jest.advanceTimersByTime(20)
    expect(onError).toHaveBeenCalledTimes(1)
  })
})
