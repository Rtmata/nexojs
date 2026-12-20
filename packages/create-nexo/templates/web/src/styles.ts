import { defineTokens, recipe } from '@nexoamigos/nexo/glyph'

/**
 * The site's colours, type and spacing, as custom properties on `:root`
 * (`--color-primary`, `--space-m`…). Each colour has a light and a dark
 * side: the page follows the system's setting.
 */
export const tokens = defineTokens(
  {
    color: {
      surface: { light: '#fbfaf7', dark: '#16161a' },
      text: { light: '#1f1f24', dark: '#ecebe6' },
      primary: { light: '#2f5bd3', dark: '#8fb0ff' },
      'on-primary': { light: '#ffffff', dark: '#10131c' },
      border: { light: '#d9d6cf', dark: '#3a3a44' },
    },
    font: { body: 'system-ui, sans-serif', mono: 'ui-monospace, monospace' },
    space: { s: '0.5rem', m: '1rem', l: '2rem' },
    radius: { box: '0.5rem' },
  },
  {
    // [foreground, background, use]: 'text' asks for 4.5:1, 'ui' (borders,
    // icons) for 3:1. Checked when this file loads, on both sides: a pair
    // that falls short throws.
    contrastChecks: [
      ['text', 'surface', 'text'],
      ['on-primary', 'primary', 'text'],
    ],
  },
)

/** The page's one column. */
export const column = recipe('column', {
  base: () => ({
    'max-inline-size': '40rem',
    margin: '0 auto',
    padding: tokens.space.l,
  }),
})

/** A framed box, for something that stands apart from the text. */
export const box = recipe('box', {
  base: () => ({
    display: 'flex',
    'align-items': 'center',
    gap: tokens.space.m,
    padding: tokens.space.m,
    border: `1px solid ${tokens.color.border}`,
    'border-radius': tokens.radius.box,
  }),
})
