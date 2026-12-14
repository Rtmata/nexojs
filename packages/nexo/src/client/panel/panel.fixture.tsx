/** The scenarios of panel.browser.test.ts, run inside each browser. */
import * as connector from '../../shared/connector/index'
import { mount } from '../omino/index'
import { attach, observe, panel, registry } from './index'
import * as param from './pieces/params'

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

const log: string[] = []

const gallery = panel({
  params: {
    start: param.number(0),
    loop: param.boolean(),
    shots: param.json([], isStrings),
  },
  connect: (el, params, { signal }) => {
    log.push(`connect ${params.start} ${params.loop} ${params.shots.length}`)
    el.setAttribute('data-connected', '')
    signal.addEventListener('abort', () => log.push('ended'))
    return { index: params.start, el }
  },
  events: {
    'click .next': (_e, ctx, matched) =>
      log.push(`next ${++ctx.index} ${matched.className}`),
    click: (_e, ctx) => log.push(`click on el ${ctx.index}`),
    'focusin input': () => log.push('focus input'),
    'pointerover .tile': () => log.push('enter tile'),
  },
})

function html(markup: string): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = markup
  document.body.replaceChildren(host)
  return host
}

export function fromMarkup() {
  log.length = 0
  const host = html(`
    <section data-panel="gallery" data-gallery-start="2" data-gallery-loop data-gallery-shots='["a","b"]'>
      <button class="next"><span>›</span></button>
      <input>
      <div class="tile"></div>
    </section>`)
  const controller = new AbortController()
  attach(host, registry({ gallery }), { signal: controller.signal })
  attach(host, registry({ gallery }), { signal: controller.signal }) // idempotent
  host
    .querySelector('span')!
    .dispatchEvent(new MouseEvent('click', { bubbles: true }))
  host.querySelector('input')!.focus()
  host
    .querySelector('.tile')!
    .dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
  controller.abort()
  host
    .querySelector('span')!
    .dispatchEvent(new MouseEvent('click', { bubbles: true }))
  return [...log]
}

export function laterChildren() {
  log.length = 0
  const host = html('<section data-panel="gallery"></section>')
  attach(host, registry({ gallery }), { signal: new AbortController().signal })
  const button = document.createElement('button')
  button.className = 'next'
  host.firstElementChild!.append(button)
  button.click()
  return [...log]
}

/** `attach` reports a panel's error as an uncaught error (naming it) and goes on with the rest. */
export function errors() {
  const caught: string[] = []
  const onError = (e: ErrorEvent) => {
    caught.push(e.error?.message ?? e.message)
    e.preventDefault()
  }
  window.addEventListener('error', onError)
  const root = html(
    '<div data-panel="nope"></div><div data-panel="gallery" data-gallery-start="two"></div><div data-panel="gallery" data-gallery-start="4"></div>',
  )
  attach(root, registry({ gallery }), { signal: new AbortController().signal })
  window.removeEventListener('error', onError)
  return [
    ...caught,
    `connected ${root.querySelectorAll('[data-connected]').length}`,
  ]
}

export function asRef() {
  log.length = 0
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  const controller = new AbortController()
  mount(
    <section ref={gallery.with({ start: 5, shots: ['x'] })}>
      <button class="next" />
    </section>,
    host,
    { signal: controller.signal, reactivity: connector },
  )
  host.querySelector('button')!.click()
  controller.abort()
  return [...log]
}

export async function observing() {
  log.length = 0
  const host = html('<main></main>')
  const controller = new AbortController()
  observe(host, registry({ gallery }), { signal: controller.signal })
  const added = document.createElement('section')
  added.setAttribute('data-panel', 'gallery')
  host.firstElementChild!.append(added)
  await new Promise((done) => setTimeout(done, 20))
  added.remove()
  await new Promise((done) => setTimeout(done, 20))
  controller.abort()
  return [...log]
}

/** What the server writes with markup(), attach reads back the same. */
export function roundTrip() {
  log.length = 0
  const panels = registry({ gallery })
  const attributes = panels.markup({
    gallery: {
      start: 4,
      loop: true,
      shots: ['a', 'b', 'c'],
    },
  })
  const section = document.createElement('section')
  for (const [name, value] of Object.entries(attributes))
    section.setAttribute(name, value === true ? '' : value)
  document.body.replaceChildren(section)
  attach(document.body, panels, { signal: new AbortController().signal })
  return [...log]
}

/** Keys whose event can't reach the panel's element from below: an error where the panel is written. */
export function unheardKeys() {
  const tried = (events: Record<string, () => void>) => {
    try {
      panel({ events })
      return 'ok'
    } catch (error) {
      return (error as Error).message
    }
  }
  return [
    tried({ 'focus input': () => {} }),
    tried({ 'toggle details': () => {} }),
    tried({ 'command .step': () => {} }),
    tried({ toggle: () => {}, focus: () => {} }),
  ]
}

/** observe given a signal already aborted: nothing connects, now or later. */
export async function observeAborted() {
  log.length = 0
  const host = html('<main></main>')
  const controller = new AbortController()
  controller.abort()
  observe(host, registry({ gallery }), { signal: controller.signal })
  const added = document.createElement('section')
  added.setAttribute('data-panel', 'gallery')
  host.firstElementChild!.append(added)
  await new Promise((done) => setTimeout(done, 20))
  return [...log]
}

/** A handler that throws is reported; the next one for the same event still runs. */
export function throwingHandler() {
  const caught: string[] = []
  const ran: string[] = []
  const onError = (e: ErrorEvent) => {
    caught.push(e.error?.message ?? e.message)
    e.preventDefault()
  }
  window.addEventListener('error', onError)
  const twice = panel({
    events: {
      'click .a': () => {
        throw new Error('first broke')
      },
      click: () => void ran.push('second ran'),
    },
  })
  const root = html(
    '<div data-panel="twice"><button class="a">a</button></div>',
  )
  attach(root, registry({ twice }), { signal: new AbortController().signal })
  root.querySelector('button')!.click()
  window.removeEventListener('error', onError)
  return [...caught, ...ran]
}

/** A connect that throws after adding a listener: that listener ends, and the next panel still connects. */
export function throwingConnect() {
  const heard: string[] = []
  const onError = (e: ErrorEvent) => e.preventDefault()
  window.addEventListener('error', onError)
  const broken = panel({
    connect: (el, _params, { signal }) => {
      el.addEventListener('click', () => heard.push('broken heard'), { signal })
      throw new Error('broke after listening')
    },
  })
  const root = html(
    '<div id="b" data-panel="broken">b</div><div data-panel="gallery" data-gallery-start="1"></div>',
  )
  attach(root, registry({ broken, gallery }), {
    signal: new AbortController().signal,
  })
  root.querySelector<HTMLElement>('#b')!.click()
  window.removeEventListener('error', onError)
  return [
    ...heard,
    `connected ${root.querySelectorAll('[data-connected]').length}`,
  ]
}

/** A panel connected inside a container, then its `data-panel` taken off: removing the container still ends it. */
export async function removedAfterUnnamed() {
  log.length = 0
  const host = html(
    '<main><div><section data-panel="gallery"></section></div></main>',
  )
  const controller = new AbortController()
  observe(host, registry({ gallery }), { signal: controller.signal })
  const section = host.querySelector('section')!
  section.removeAttribute('data-panel')
  section.parentElement!.remove()
  await new Promise((done) => setTimeout(done, 20))
  const seen = [...log] // read before the abort below, which would end it anyway
  controller.abort()
  return seen
}

/** A connect that attaches its own element again: the panel connects once, no recursion. */
export function reentrant() {
  let connects = 0
  const onError = (e: ErrorEvent) => e.preventDefault()
  window.addEventListener('error', onError)
  const nested = panel({
    connect: (el, _params, { signal }) => {
      connects++
      if (connects < 50) attach(el, panels, { signal })
    },
  })
  const panels = registry({ nested })
  const root = html('<div data-panel="nested"></div>')
  attach(root, panels, { signal: new AbortController().signal })
  window.removeEventListener('error', onError)
  return [`connects ${connects}`]
}

/** observe whose signal ends while it attaches: no observer is left behind to end other connections. */
export async function observeEndedWhileAttaching() {
  log.length = 0
  const host = html(
    '<main><div data-panel="stopper"></div><aside></aside></main>',
  )
  const controller = new AbortController()
  const stopper = panel({ connect: () => controller.abort() })
  observe(host, registry({ stopper }), { signal: controller.signal })
  const other = document.createElement('section')
  other.setAttribute('data-panel', 'gallery')
  host.querySelector('aside')!.append(other)
  attach(other, registry({ gallery }), { signal: new AbortController().signal })
  await new Promise((done) => setTimeout(done, 20))
  other.remove()
  await new Promise((done) => setTimeout(done, 20))
  return [...log]
}

/** A key whose selector the browser can't read is an error where the panel is written, naming the key. */
export function malformedSelector() {
  try {
    panel({ events: { 'click ..next': () => {} } })
    return 'ok'
  } catch (error) {
    return (error as Error).message
  }
}

/** Only the first space ends the event type: spaces inside the selector stay as written. */
export function spacedSelector() {
  const heard: string[] = []
  const labelled = panel({
    events: {
      'click [data-label="a  b"]': (_e, _ctx, matched) =>
        void heard.push(matched.getAttribute('data-label')!),
    },
  })
  const root = html(
    '<div data-panel="labelled"><button data-label="a  b">x</button></div>',
  )
  attach(root, registry({ labelled }), { signal: new AbortController().signal })
  root.querySelector('button')!.click()
  return heard
}
