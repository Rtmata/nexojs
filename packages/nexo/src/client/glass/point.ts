/**
 * A point, `[x, y]`, as a new pair: what a filter's field or option holds,
 * checked where the filter is made and on every `make` (a field can be
 * changed at any time). Anything else, `{ x, y }` say, would reach the
 * shader as NaN; it throws instead, naming `where` (`"zoomBlur's
 * center"`) and saying how to write it (`written`, `[x, y]` unless the
 * pair is something else).
 *
 *   pointOf(rush.center, "zoomBlur's center") // [80, 60]
 */
export function pointOf(
  value: unknown,
  where: string,
  written = '[x, y]',
): [number, number] {
  if (isPoint(value)) return [value[0], value[1]]
  throw new Error(`glass: ${where} is ${shown(value)}; write ${written}`)
}

/**
 * The same, where one number is also taken for both `x` and `y`.
 *
 *   pairOf(4, "bloom's strength") // [4, 4]
 */
export function pairOf(value: unknown, where: string): [number, number] {
  if (Number.isFinite(value)) return [value as number, value as number]
  if (isPoint(value)) return [value[0], value[1]]
  throw new Error(
    `glass: ${where} is ${shown(value)}; write [x, y], or one number for both`,
  )
}

/**
 * A matrix, `length` finite numbers, as a new list: what a filter's
 * `matrix` holds, checked where the filter is made and on every `make`.
 * Fewer or more numbers would leave the shader reading another filter's
 * matrix, or none; it throws instead, naming `where`.
 *
 *   matrixOf(edges.matrix, 9, "convolution's matrix")
 */
export function matrixOf(
  value: unknown,
  length: number,
  where: string,
): number[] {
  const numbers = Array.isArray(value) ? [...value] : null // dense: a hole is undefined, which `every` would skip
  if (numbers?.length === length && numbers.every((n) => Number.isFinite(n)))
    return numbers
  const given =
    numbers && numbers.length !== length
      ? `has ${numbers.length} numbers`
      : `is ${shown(numbers ?? value)}`
  throw new Error(`glass: ${where} ${given}; write ${length} finite numbers`)
}

function isPoint(value: unknown): value is readonly [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => Number.isFinite(n))
  )
}

/** A value as an error message shows it: a list with its NaNs, an object as JSON, a string quoted. */
export function shown(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(shown).join(', ')}]`
  if (typeof value === 'object' && value !== null) return JSON.stringify(value)
  if (typeof value === 'string') return `'${value}'`
  return String(value)
}
