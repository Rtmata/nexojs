/**
 * Per-piece imports: importing one piece through a module's index
 * bundles no more than importing that piece by its own path. It holds
 * because the package declares `sideEffects` (only bridge's script acts
 * on import) and every index only lists its pieces.
 */
import { describe, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const SRC = resolve(import.meta.dir, '../packages/nexo/src')

/** One piece per module, and one imported name from it. */
const CASES: [module: string, piece: string, name: string][] = [
  ['shared/connector/index.ts', 'shared/connector/pieces/signal.ts', 'signal'],
  ['shared/omino/index.ts', 'shared/omino/pieces/for.ts', 'For'],
  ['shared/boat/index.ts', 'shared/boat/pieces/route.ts', 'route'],
  ['client/boat/index.ts', 'client/boat/pieces/sources.ts', 'historyUrl'],
  ['shared/terminal/index.ts', 'shared/terminal/pieces/http.ts', 'http'],
  ['client/panel/index.ts', 'client/panel/pieces/tabs.ts', 'tabs'],
  ['client/panel/index.ts', 'client/panel/pieces/drag.ts', 'dragPanel'],
  ['client/theater/index.ts', 'client/theater/pieces/animate.ts', 'animate'],
  ['client/theater/index.ts', 'client/theater/pieces/scroll.ts', 'scroll'],
  [
    'shared/glyph/index.ts',
    'shared/glyph/pieces/define-tokens.ts',
    'defineTokens',
  ],
  ['shared/glyph/index.ts', 'shared/glyph/pieces/readable-on.ts', 'readableOn'],
  [
    'shared/glyph/index.ts',
    'shared/glyph/pieces/define-theme.ts',
    'defineTheme',
  ],
  ['client/glyph/index.ts', 'client/glyph/pieces/adopt-theme.ts', 'adoptTheme'],
  ['client/cable/index.ts', 'client/cable/pieces/clear.ts', 'clear'],
  ['client/cable/index.ts', 'client/cable/pieces/fit-canvas.ts', 'fitCanvas'],
  [
    'client/cable/index.ts',
    'client/cable/pieces/particles.ts',
    'particleBuffers',
  ],
  ['client/island/index.ts', 'client/island/pieces/scene.ts', 'group'],
  ['client/island/index.ts', 'client/island/pieces/text.ts', 'bitmapText'],
  ['client/island/index.ts', 'client/island/pieces/graphics.ts', 'graphics'],
  ['client/island/index.ts', 'client/island/pieces/mesh.ts', 'bendable'],
  ['client/island/index.ts', 'client/island/pieces/particles.ts', 'particles'],
  ['client/island/index.ts', 'client/island/pieces/hit-test.ts', 'hitTest'],
  ['client/island/index.ts', 'client/island/pieces/coordinates.ts', 'toLocal'],
  ['client/line/index.ts', 'client/line/pieces/ticker.ts', 'ticker'],
  ['client/line/index.ts', 'client/line/pieces/assets.ts', 'loadImage'],
  ['client/line/index.ts', 'client/line/pieces/tree.ts', 'add'],
  ['client/line/index.ts', 'client/line/pieces/node.ts', 'FILTER_POSITION'],
  ['client/line/index.ts', 'client/line/pieces/events.ts', 'on'],
  [
    'client/line/index.ts',
    'client/line/pieces/forward-events.ts',
    'forwardEvents',
  ],
  ['client/glass/index.ts', 'client/glass/pieces/alpha.ts', 'alpha'],
  ['client/glass/index.ts', 'client/glass/pieces/adjustment.ts', 'adjustment'],
  ['client/glass/index.ts', 'client/glass/pieces/ascii.ts', 'ascii'],
  ['client/glass/index.ts', 'client/glass/pieces/bevel.ts', 'bevel'],
  ['client/glass/index.ts', 'client/glass/pieces/bloom.ts', 'bloom'],
  [
    'client/glass/index.ts',
    'client/glass/pieces/advanced-bloom.ts',
    'advancedBloom',
  ],
  [
    'client/glass/index.ts',
    'client/glass/pieces/backdrop-blur.ts',
    'backdropBlur',
  ],
  ['client/glass/index.ts', 'client/glass/pieces/bulge-pinch.ts', 'bulgePinch'],
  [
    'client/glass/index.ts',
    'client/glass/pieces/color-gradient.ts',
    'colorGradient',
  ],
  ['client/glass/index.ts', 'client/glass/pieces/color-map.ts', 'colorMap'],
  [
    'client/glass/index.ts',
    'client/glass/pieces/color-overlay.ts',
    'colorOverlay',
  ],
  [
    'client/glass/index.ts',
    'client/glass/pieces/color-replace.ts',
    'colorReplace',
  ],
  [
    'client/glass/index.ts',
    'client/glass/pieces/convolution.ts',
    'convolution',
  ],
  ['client/glass/index.ts', 'client/glass/pieces/cross-hatch.ts', 'crossHatch'],
  ['client/glass/index.ts', 'client/glass/pieces/dot.ts', 'dot'],
  ['client/glass/index.ts', 'client/glass/pieces/drop-shadow.ts', 'dropShadow'],
  ['client/glass/index.ts', 'client/glass/pieces/emboss.ts', 'emboss'],
  ['client/glass/index.ts', 'client/glass/pieces/glitch.ts', 'glitch'],
  ['client/glass/index.ts', 'client/glass/pieces/glow.ts', 'glow'],
  ['client/glass/index.ts', 'client/glass/pieces/godray.ts', 'godray'],
  [
    'client/glass/index.ts',
    'client/glass/pieces/hsl-adjustment.ts',
    'hslAdjustment',
  ],
  ['client/glass/index.ts', 'client/glass/pieces/kawase-blur.ts', 'kawaseBlur'],
  ['client/glass/index.ts', 'client/glass/pieces/luma.ts', 'luma'],
  ['client/glass/index.ts', 'client/glass/pieces/motion-blur.ts', 'motionBlur'],
  [
    'client/glass/index.ts',
    'client/glass/pieces/multi-color-replace.ts',
    'multiColorReplace',
  ],
  ['client/glass/index.ts', 'client/glass/pieces/fxaa.ts', 'fxaa'],
  ['client/glass/index.ts', 'client/glass/pieces/old-film.ts', 'oldFilm'],
  ['client/glass/index.ts', 'client/glass/pieces/outline.ts', 'outline'],
  ['client/glass/index.ts', 'client/glass/pieces/pixelate.ts', 'pixelate'],
  ['client/glass/index.ts', 'client/glass/pieces/radial-blur.ts', 'radialBlur'],
  ['client/glass/index.ts', 'client/glass/pieces/reflection.ts', 'reflection'],
  ['client/glass/index.ts', 'client/glass/pieces/rgb-split.ts', 'rgbSplit'],
  ['client/glass/index.ts', 'client/glass/pieces/shockwave.ts', 'shockwave'],
  [
    'client/glass/index.ts',
    'client/glass/pieces/simple-lightmap.ts',
    'simpleLightmap',
  ],
  [
    'client/glass/index.ts',
    'client/glass/pieces/simplex-noise.ts',
    'simplexNoise',
  ],
  ['client/glass/index.ts', 'client/glass/pieces/tilt-shift.ts', 'tiltShift'],
  ['client/glass/index.ts', 'client/glass/pieces/twist.ts', 'twist'],
  ['client/glass/index.ts', 'client/glass/pieces/zoom-blur.ts', 'zoomBlur'],
  ['client/glass/index.ts', 'client/glass/pieces/blur.ts', 'blur'],
  ['client/glass/index.ts', 'client/glass/pieces/color-matrix.ts', 'sepia'],
  ['client/glass/index.ts', 'client/glass/pieces/crt.ts', 'crt'],
  [
    'client/glass/index.ts',
    'client/glass/pieces/displacement.ts',
    'displacement',
  ],
  ['client/glass/index.ts', 'client/glass/pieces/noise.ts', 'noise'],
  [
    'client/cable/index.ts',
    'client/cable/pieces/apply-filters.ts',
    'applyFilters',
  ],
  ['client/cable/index.ts', 'client/cable/pieces/upscale.ts', 'upscale'],
  [
    'client/cable/index.ts',
    'client/cable/pieces/blend-modes.ts',
    'BLEND_FRAGMENTS',
  ],
  ['client/cable/index.ts', 'client/cable/pieces/mask.ts', 'MASK_FRAGMENT'],
  ['client/jungle/index.ts', 'client/jungle/pieces/play.ts', 'play'],
  [
    'client/jungle/index.ts',
    'client/jungle/pieces/decibels.ts',
    'gainToDecibels',
  ],
]

/** The minified bundle of an entry that imports `name` from `file` and keeps it. */
async function bundled(
  dir: string,
  file: string,
  name: string,
): Promise<number> {
  const entry = join(dir, `${name}-${file.replaceAll('/', '_')}`)
  await writeFile(
    entry,
    `import { ${name} } from '${join(SRC, file)}'\nconsole.log(${name})\n`,
  )
  const built = await Bun.build({
    entrypoints: [entry],
    minify: true,
    target: 'browser',
  })
  if (!built.success)
    throw new AggregateError(built.logs, `pieces: ${file} did not build`)
  return (await built.outputs[0]!.text()).length
}

describe('per-piece imports', () => {
  test.each(CASES)(
    '%s → %s: the index bundles no more than the piece',
    async (module, piece, name) => {
      const dir = await mkdtemp(join(tmpdir(), 'nexo-pieces-'))
      try {
        const [fromIndex, fromPiece] = await Promise.all([
          bundled(dir, module, name),
          bundled(dir, piece, name),
        ])
        expect(fromIndex).toBeLessThanOrEqual(fromPiece + 64) // a few bytes of naming at most
      } finally {
        await rm(dir, { recursive: true })
      }
    },
  )
})
