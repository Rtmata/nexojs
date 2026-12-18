/** What island holds of a backend: its own values as handles of their kind, checked by TypeScript (`bunx tsc --noEmit`). */
import { expect, test } from 'bun:test'
import type { Handle, HeldBackend, QuadBackend, TextureLike } from './backend'
import { draw } from './draw'
import type { Node } from './nodes'
import type { Renderer } from './renderer'

test("island holds a batch, a recording and a pool as kinds of their own: one can't be passed where another goes", () => {
  const mixUps = (
    backend: HeldBackend,
    batch: Handle<'batch'>,
    recording: Handle<'recording'>,
    pool: Handle<'pool'>,
  ) => {
    // @ts-expect-error a batch isn't sealed: only a recording is
    backend.seal(batch)
    // @ts-expect-error a recording isn't flushed: it is replayed
    backend.flush(recording)
    // @ts-expect-error a pool isn't a recording
    backend.replay(null, pool)
    backend.addQuad(recording, null, {
      corners: [0, 0, 0, 0, 0, 0, 0, 0],
      tint: [1, 1, 1, 1],
    }) // a recording being filled takes quads as a batch does
  }
  expect(mixUps).toBeFunction()
})

test("draw's target is something with a texture, as the backend's targets are: a texture alone doesn't compile", () => {
  const targets = (
    view: Renderer,
    node: Node,
    sharp: { readonly texture: TextureLike },
  ) => {
    // @ts-expect-error a framebuffer's texture isn't where to draw: the framebuffer is
    draw(view, node, { target: sharp.texture })
    draw(view, node, { target: sharp })
  }
  expect(targets).toBeFunction()
})

test("a backend's batch carries `draw`, which island sets and its flush reads: a batch without it doesn't compile", () => {
  const batches = (held: QuadBackend<null>) => {
    // @ts-expect-error a batch with no `draw` for island to set
    const bare: QuadBackend<null, { readonly kind: 'bare' }> | null = null
    return [held, bare]
  }
  expect(batches).toBeFunction()
})
