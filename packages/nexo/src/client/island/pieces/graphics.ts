/** The `graphics` piece: shapes as plain data, filled and stroked with colours, gradients, patterns and textures, and read from SVG. */
export {
  arc,
  bezierTo,
  circle,
  closePath,
  cut,
  ellipse,
  erase,
  fill,
  graphics,
  lineTo,
  moveTo,
  poly,
  quadraticTo,
  rect,
  roundRect,
  stroke,
} from '../graphics'
export type { Color, Drawn, Graphics } from '../graphics'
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
