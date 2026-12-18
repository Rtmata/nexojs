/**
 * panel: behaviors for markup that's already there: the HTML comes from the
 * server, and a panel only gives it behavior. A panel is a plain function of
 * `(el, { signal })`, like omino's `ref`; `attach` connects the ones markup
 * names with `data-panel`. The core imports nothing outside panel/ (core.test.ts
 * checks it); the built-in panels also use the client's shared motion/,
 * settle/ and focus/ (reduced motion, page speed, pointer tracking, waiting
 * for animations, what is interactive and rendered), so they come along in
 * a bundle that uses those panels.
 */
export * from './pieces/core'
/** The built-in panels, one piece each. Register them like your own: `registry({ tabs, gallery })`. */
export * from './pieces/focusgroup'
export * from './pieces/tabs'
export * from './pieces/dialog'
export * from './pieces/feed'
export * from './pieces/close-top'
export * from './pieces/confirm-on-hold'
export * from './pieces/press-hold'
export * from './pieces/gesture'
export * from './pieces/hover-intent'
export * from './pieces/keymap'
export * from './pieces/slider'
export * from './pieces/activity'
export * from './pieces/decode'
export * from './pieces/indicator'
export * from './pieces/replay'
export * from './pieces/sequence'
export * from './pieces/tokens'
export * from './pieces/typewriter'
export * from './pieces/listbox'
export * from './pieces/combobox'
export * from './pieces/menu'
export * from './pieces/tooltip'
export * from './pieces/toast'
export * from './pieces/accordion'
export * from './pieces/switch'
export * from './pieces/grid'
export * from './pieces/tree'
export * from './pieces/carousel'
export * from './pieces/splitter'
export * from './pieces/reveal'
export * from './pieces/parallax'
export * from './pieces/drag'
export * from './pieces/pinch'
export * from './pieces/sound'
