/** island's nodes keep line's contract: the shared fields, and line's add and remove. */
import { keepsLineContract } from '../line/contract.fixture'
import type { BitmapFont } from './font/bitmap-font'
import { bitmapText } from './font/bitmap-text'
import { graphics } from './graphics'
import { group, nineSlice, sprite, tiling } from './nodes'
import { particles } from './particles'
import { text } from './text'
import { alongPath, bendable, triangles } from './triangles'

const box = { width: 10, height: 10 }
const font = { fontSize: 32 } as BitmapFont // only read for its size here

keepsLineContract(
  'island',
  {
    group: () => group(),
    sprite: () => sprite(box),
    tiling: () => tiling(box),
    nineSlice: () => nineSlice(box),
    graphics: () => graphics(),
    triangles: () => triangles(box, { positions: [], uvs: [] }),
    bendable: () =>
      bendable(box, { width: 10, height: 10, columns: 1, rows: 1 }),
    alongPath: () => alongPath(box, [0, 0, 10, 0]),
    text: () => text('a'),
    bitmapText: () => bitmapText(font, 'a'),
    particles: () => particles(box, { capacity: 4 }),
  },
  () => group(),
)
