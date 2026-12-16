/**
 * The visitor's microphone as a node of `context`, once they allow it:
 * connect it to an analyser for a level meter or a tuner, or to a bus
 * to hear it. When `signal` aborts the microphone is let go (the
 * browser's recording mark goes away) and the node leaves the graph.
 * `constraints` are `getUserMedia`'s for audio (`{ echoCancellation:
 * false }` for music). Not allowed, or no microphone, is an error with
 * the platform's own name in it (`NotAllowedError`, `NotFoundError`).
 *
 *   const mic = await microphone(context, { signal })
 *   mic.connect(meter)
 */
export async function microphone(
  context: AudioContext,
  options: {
    readonly signal: AbortSignal
    readonly constraints?: MediaTrackConstraints
  },
): Promise<MediaStreamAudioSourceNode> {
  const { signal, constraints = {} } = options
  if (signal.aborted) throw signal.reason // given up on before the visitor is asked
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
  let node: MediaStreamAudioSourceNode
  try {
    node = new MediaStreamAudioSourceNode(context, { mediaStream: stream })
  } catch (error) {
    // nothing else could let the microphone go: no node, no signal tied yet
    for (const track of stream.getTracks()) track.stop()
    const { name, message } = error as Error
    throw new Error(
      `jungle: the microphone opened, but its node couldn't be made (${name}): ${message}`,
      { cause: error },
    )
  }
  const close = () => {
    for (const track of stream.getTracks()) track.stop()
    node.disconnect()
  }
  if (signal.aborted) {
    // given up on while the visitor was asked
    close()
    throw signal.reason
  }
  signal.addEventListener('abort', close, { once: true })
  return node
}
