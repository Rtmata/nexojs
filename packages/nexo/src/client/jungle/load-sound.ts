import { fetched, throughCache, type Fetching } from '../loading/load'

/**
 * A cache of what was loaded, as line's `assets({ signal })` gives one:
 * entries by kind and URL, kept until its signal aborts. jungle declares
 * only the shape it uses, so line's cache fits without jungle importing
 * line.
 */
export interface SoundCache {
  readonly signal: AbortSignal
  readonly entries: Map<string, Promise<unknown>>
}

export interface LoadSoundOptions {
  /** Stops this caller's waiting; without a cache, the loading too. */
  readonly signal: AbortSignal
  /** Where to keep and find what was loaded: the loading then lives by the cache's signal. */
  readonly cache?: SoundCache
  /** `fetch`'s own: `'low'` for what loads in the background. Taken from the first caller, who starts the loading. */
  readonly priority?: RequestPriority
}

/**
 * One sound file, fetched and decoded at `context`'s sample rate into an
 * `AudioBuffer`: any format this browser decodes. One that it can't is
 * an error that says so, so you can offer another.
 *
 *   const jump = await loadSound(context, '/audio/jump.ogg', { signal })
 *   const { bgm } = await loadBundle(
 *     { bgm: (o) => loadSound(context, '/audio/bgm.ogg', o) },
 *     { signal, cache: assets({ signal }) },
 *   )
 */
export function loadSound(
  context: BaseAudioContext,
  url: string,
  options: LoadSoundOptions,
): Promise<AudioBuffer> {
  const key = `sound ${url} ${context.sampleRate}` // decoded at another rate is another buffer
  return throughCache(key, options, (fetching) =>
    decoded(context, url, fetching),
  )
}

async function decoded(
  context: BaseAudioContext,
  url: string,
  fetching: Fetching,
): Promise<AudioBuffer> {
  const { signal } = fetching
  const response = await fetched('jungle', url, fetching)
  const bytes = await response.arrayBuffer()
  const buffer = await context.decodeAudioData(bytes).catch((error: Error) => {
    throw new Error(
      `jungle: ${url} can't be decoded here (${error.name}); this browser may not play this format: offer another`,
      { cause: error },
    )
  })
  if (signal.aborted) throw signal.reason // given up on while it was decoded
  return buffer
}
