/**
 * Degrees as radians, the unit every rotation field takes. Named as
 * GLSL's `radians()`, which does the same.
 *
 *   coin.rotation = radians(45)
 */
export function radians(degrees: number): number {
  return (degrees * Math.PI) / 180
}
