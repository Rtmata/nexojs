import { trigger, type Cue } from './cue'
import { play } from './play'

/** What both ends of a worker have: a way to post, and messages to listen to. */
export interface MessageEnd {
  postMessage(message: unknown): void
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent) => void,
    options: { readonly signal: AbortSignal },
  ): void
}

/** What a sound posted by name carries: a one-shot's settings, and where it plays. */
export interface SoundMessage {
  /** Which of `playMessages`' destinations it plays to: `default` when left out. */
  readonly destination?: string
  readonly volume?: number
  readonly playbackRate?: number
  readonly detune?: number
  /** In ms, as `play`'s. */
  readonly offset?: number
  /** In ms, as `play`'s. */
  readonly duration?: number
}

/** The message `postSound` posts and `playMessages` reads. */
interface PlayMessage {
  readonly type: 'jungle:play'
  readonly name: string
  readonly options?: SoundMessage
}

/**
 * The worker's half of sound: a worker has no Web Audio (no engine gives
 * it one), so it posts the name of a sound for the page to play, as a
 * plain message (`{ type: 'jungle:play', name, options }`). A buffer's
 * name takes `options`; a cue's plays as it was set up. No loop (nothing
 * here could stop one) and no `when` (the worker has no audio clock).
 *
 *   postSound(self, 'jump')
 *   postSound(self, 'coin', { destination: 'effects', volume: 0.5 })
 */
export function postSound(
  scope: Pick<MessageEnd, 'postMessage'>,
  name: string,
  options?: SoundMessage,
): void {
  scope.postMessage({
    type: 'jungle:play',
    name,
    options,
  } satisfies PlayMessage)
}

/**
 * The page's half: plays the sounds `worker` posts by name, until
 * `signal` aborts. A cue's name triggers it; a buffer's plays to the
 * destination its message names, or to `destinations.default`. Your own
 * `onmessage` sees these messages too: skip the `jungle:` ones.
 *
 *   playMessages(worker, { sounds: { jump, coin: coins }, destinations: { default: effects }, signal })
 */
export function playMessages(
  worker: MessageEnd,
  options: {
    readonly sounds: Readonly<Record<string, AudioBuffer | Cue>>
    readonly destinations?: Readonly<Record<string, AudioNode>>
    readonly signal: AbortSignal
  },
): void {
  const { sounds, destinations = {}, signal } = options
  if (signal.aborted) return
  const played = ({ data }: MessageEvent<PlayMessage>) => {
    if (data?.type !== 'jungle:play') return
    const { name, options: posted } = data
    const sound = sounds[name]
    if (!sound)
      throw new Error(
        `jungle: the worker posted ${name}, and playMessages has no sound by that name; it has ${Object.keys(sounds).join(', ')}`,
      )
    if (!(sound instanceof AudioBuffer)) {
      if (posted)
        throw new Error(
          `jungle: ${name} is a cue, which plays as it was set up; post it with no options`,
        )
      trigger(sound)
      return
    }
    const { destination = 'default', ...settings } = posted ?? {}
    const node = destinations[destination]
    if (!node)
      throw new Error(
        `jungle: ${name} was posted to ${destination}, and playMessages has no destination by that name; give it destinations: { ${destination}: bus }`,
      )
    play(sound, node, settings)
  }
  worker.addEventListener('message', played, { signal })
}
