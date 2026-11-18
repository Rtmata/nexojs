/** The `graphics` piece: shapes as plain data, filled and stroked with colours, gradients, patterns and textures, and read from SVG. */
export {
  arc,
  arcTo,
  arcToSvg,
  bezierTo,
  chamferRect,
  circle,
  closePath,
  cut,
  ellipse,
  erase,
  fill,
  filletRect,
  graphics,
  lineTo,
  moveTo,
  poly,
  quadraticTo,
  rect,
  regularPoly,
  roundPoly,
  roundRect,
  roundShape,
  star,
  stroke,
} from '../graphics'
export type { Color, Drawn, Graphics, RoundCorner } from '../graphics'
export { linearGradient, pattern, radialGradient } from '../fills'
export { svgPath } from '../svg-path'
export { svg } from '../svg'
export type {
  ColorStop,
  FillStyle,
  LinearGradient,
  Paint,
  Pattern,
  PatternTexture,
  RadialGradient,
  Repetition,
  TextureFill,
  TextureSpace,
} from '../fills'
export type { Cap, Join, StrokeStyle } from '../vector/stroke'
