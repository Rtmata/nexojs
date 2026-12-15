import { canvasSource, type PointerInput, type PointerSource } from './events'

/** What both ends of a worker have: a way to post, and messages to listen to. */
export interface MessageEnd {
  postMessage(message: unknown): void
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent) => void,
    options: { readonly signal: AbortSignal },
  ): void
}

/** The messages `forwardEvents` and `pointerMessages` exchange, by `type`. */
type PointerMessage =
  | { readonly type: 'line:pointer'; readonly input: PointerInput }
  | { readonly type: 'line:cursor'; readonly cursor: string }

/**
 * The page's half of events for a scene in a worker, until `signal`
 * aborts: the canvas's pointer and wheel input is posted to `worker` as
 * plain messages (`{ type: 'line:pointer', input }`, the canvas's CSS
 * size included, so the worker maps points), and the cursor the worker
 * asks for (`{ type: 'line:cursor', cursor }`) is shown on the canvas.
 * Your own `onmessage` sees those too: skip the `line:` ones.
 *
 *   const offscreen = canvas.transferControlToOffscreen()
 *   worker.postMessage({ canvas: offscreen }, [offscreen])
 *   forwardEvents(canvas, worker, { signal })
 */
export function forwardEvents(
  canvas: HTMLCanvasElement,
  worker: MessageEnd,
  { signal }: { readonly signal: AbortSignal },
): void {
  if (signal.aborted) return
  // the canvas as events reads it on the page: its input, and its cursor
  // with the canvas's own given back off every node
  const source = canvasSource(canvas)
  const post = (message: PointerMessage) => worker.postMessage(message)
  source.listen(
    ({ preventDefault: _, ...input }) => post({ type: 'line:pointer', input }), // a function can't be posted: the DOM event is gone by the time the worker reads it
    { signal },
  )
  const showCursor = ({ data }: MessageEvent<PointerMessage>) => {
    if (data?.type === 'line:cursor') source.cursor(data.cursor)
  }
  worker.addEventListener('message', showCursor, { signal })
}

/**
 * The worker's half: the input `forwardEvents` posts, as the source
 * `events` reads, and the cursor posted back. The scene code is the same
 * as on the page.
 *
 *   events(pointerMessages(self), stage, { signal, view: mapPosition(view), hitTest: hitTestOf(view) })
 */
export function pointerMessages(scope: MessageEnd): PointerSource {
  return {
    listen: (take, { signal }) => {
      const read = ({ data }: MessageEvent<PointerMessage>) => {
        if (data?.type === 'line:pointer') take(data.input)
      }
      scope.addEventListener('message', read, { signal })
    },
    cursor: (cursor) =>
      scope.postMessage({
        type: 'line:cursor',
        cursor,
      } satisfies PointerMessage),
  }
}
