import { expect, test } from 'bun:test'
import { whenAskedToStop } from './stop'

/** `run` with process.exit recording its code instead of exiting. */
function exitsDuring(run: () => void): number[] {
  const codes: number[] = []
  const exit = process.exit
  process.exit = ((code?: number) =>
    void codes.push(code ?? 0)) as typeof process.exit
  try {
    run()
  } finally {
    process.exit = exit
  }
  return codes
}

for (const [name, code] of [
  ['SIGTERM', 143],
  ['SIGINT', 130],
] as const)
  test(`${name} aborts the signal; asked a second time, the process exits at once (${code})`, () => {
    const signal = whenAskedToStop()
    const first = exitsDuring(() => process.emit(name))
    expect(signal.aborted).toBe(true)
    expect(first).toEqual([])
    expect(exitsDuring(() => process.emit(name))).toEqual([code])
  })
