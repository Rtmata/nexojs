/** The `graphics` piece: shapes as plain data, filled and stroked with colours, gradients, patterns and textures, and read from SVG; drawn as triangles (`graphics`) or with smooth edges worked out on the GPU (`smoothGraphics`). */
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
  image,
  lineTo,
  moveTo,
  poly,
  quadraticTo,
  rect,
  regularPoly,
  roundPoly,
  roundRect,
  roundShape,
  smoothGraphics,
  star,
  stroke,
} from '../graphics'
export type {
  Color,
  Drawn,
  Graphics,
  ImageOptions,
  RoundCorner,
  SmoothGraphics,
} from '../graphics'
export { linearGradient, pattern, radialGradient } from '../fills'
export { svgPath } from '../svg-path'
export { svg } from '../svg'
export { svgOf } from '../svg-of'
export type {
  ColorFill,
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
export type { FillRule } from '../vector/crossing'
