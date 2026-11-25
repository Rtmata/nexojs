/**
 * The visitor's microphone as a node of `context`, once they allow it:
 * connect it to an analyser for a level meter or a tuner, or to a bus
 * to hear it. When `signal` aborts the microphone is let go (the
 * browser's recording mark goes away) and the node leaves the graph.
 * `constraints` are `getUserMedia`'s for audio (`{ echoCancellation:
 * false }` for music). Not allowed, or no microphone, is an error with
 * the platform's own name in it (`NotAllowedError`, `NotFoundError`).
 *
 *   const voice = await microphone(context, { signal })
 *   voice.connect(meter)
 */
export async function microphone(
  context: AudioContext,
  options: {
    readonly signal: AbortSignal
    readonly constraints?: MediaTrackConstraints
  },
): Promise<MediaStreamAudioSourceNode> {
  const { signal, constraints = {} } = options
  if (!navigator.mediaDevices)
    throw new Error(
      'jungle: microphone needs a secure page (https or localhost); this one has no navigator.mediaDevices',
    )
  const stream = await navigator.mediaDevices
    .getUserMedia({ audio: constraints })
    .catch((error: Error) => {
      throw new Error(
        `jungle: no microphone could be opened (${error.name}): ${error.message}`,
        { cause: error },
      )
    })
  const node = new MediaStreamAudioSourceNode(context, { mediaStream: stream })
  const close = () => {
    for (const track of stream.getTracks()) track.stop()
    node.disconnect()
  }
  if (signal.aborted) throw (close(), signal.reason) // given up on while the visitor was asked
  signal.addEventListener('abort', close, { once: true })
  return node
}
