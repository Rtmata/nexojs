/**
 * Browsers keep an `AudioContext` suspended until the visitor presses,
 * taps or types; this resumes it on the first press, key or tap on the
 * page, until it runs, and again after the system interrupts it (a phone
 * call, another app's audio: the `interrupted` state). A `suspend()`
 * your page asks for once the context has run is left alone: a press
 * doesn't undo it. Until `signal` aborts.
 *
 *   const context = new AudioContext()
 *   resumeOnInput(context, { signal })
 */
export function resumeOnInput(
  context: AudioContext,
  { signal }: { readonly signal: AbortSignal },
): void {
  if (signal.aborted) return
  let input: AbortController | null = null
  const listen = () => {
    if (input) return
    input = new AbortController()
    const both = AbortSignal.any([signal, input.signal])
    const resume = () => void context.resume()
    // the events that count as the visitor's own gesture, caught before the page can stop them
    for (const type of ['pointerdown', 'keydown', 'touchend'])
      document.addEventListener(type, resume, { capture: true, signal: both })
  }
  const follow = () => {
    if (context.state === 'interrupted') listen()
    else if (context.state === 'running' || context.state === 'closed') {
      input?.abort()
      input = null
    }
  }
  context.addEventListener('statechange', follow, { signal })
  if (context.state !== 'running') listen()
}
