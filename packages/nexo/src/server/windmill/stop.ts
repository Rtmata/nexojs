/** The signals a service manager or a terminal sends to ask a process to stop, and the exit code each one means (128 + its number). */
const STOP_SIGNALS = { SIGTERM: 143, SIGINT: 130 } as const

type StopSignal = keyof typeof STOP_SIGNALS

/**
 * A signal aborted when the process is asked to stop: SIGTERM (systemd,
 * Docker) or SIGINT (Ctrl+C). Give it to `listen`, and keep stops
 * taking new requests and lets the running ones finish. Asked a second
 * time while stopping, the process exits at once.
 *
 *   server.listen(3000, { built: './dist', signal: whenAskedToStop() })
 */
export function whenAskedToStop(): AbortSignal {
  const stopping = new AbortController()
  const names = Object.keys(STOP_SIGNALS) as StopSignal[]
  // one listener per signal, so each knows which one came (a signal emitted by code carries no name)
  const listeners = names.map((name) => [name, () => asked(name)] as const)
  const asked = (name: StopSignal) => {
    if (!stopping.signal.aborted) {
      stopping.abort(new Error(`windmill: asked to stop (${name})`))
      return
    }
    for (const [each, listener] of listeners) process.off(each, listener)
    process.exit(STOP_SIGNALS[name])
  }
  for (const [name, listener] of listeners) process.on(name, listener)
  return stopping.signal
}
