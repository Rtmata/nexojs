import { straight } from '../color/css'

/**
 * Red, green and blue, 0 to 1, of `0xRRGGBB` or a CSS colour (`'tomato'`,
 * `'#ff6347'`), the two ways glass's filters take a colour, as Pixi's
 * do. A CSS colour's own alpha is left out: the filters that take a
 * colour have their own alpha, as in Pixi.
 *
 *   channels(0xff0000) // [1, 0, 0]
 *   channels('white') // [1, 1, 1]
 */
export function channels(color: number | string): [number, number, number] {
  if (typeof color === 'string')
    return straight(color, 'glass').slice(0, 3) as [number, number, number]
  return [(color >> 16) & 255, (color >> 8) & 255, color & 255].map(
    (c) => c / 255,
  ) as [number, number, number]
}
