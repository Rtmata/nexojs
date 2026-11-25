import { expect, test } from 'bun:test'
import { registry, soundPanel } from '../index'

const trigger = (_cue: { readonly file: string }) => {}
const cues = {
  primary: { file: 'primary.ogg' },
  secondary: { file: 'secondary.ogg' },
  icon: { file: 'icon.ogg' },
}

test("server markup names the cue by its key, and the event only when it isn't a click", () => {
  const panels = registry({ sound: soundPanel(trigger, cues) })
  expect(panels.markup({ sound: { cue: 'primary' } })).toEqual({
    'data-panel': 'sound',
    'data-sound-cue': 'primary',
  })
  expect(panels.markup({ sound: { cue: 'icon', on: 'pointerdown' } })).toEqual({
    'data-panel': 'sound',
    'data-sound-cue': 'icon',
    'data-sound-on': 'pointerdown',
  })
  // @ts-expect-error a cue is one of the names given to soundPanel
  panels.markup({ sound: { cue: 'tertiary' } })
})
