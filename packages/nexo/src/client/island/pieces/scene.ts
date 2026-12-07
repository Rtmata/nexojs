/** The `scene` piece: island's nodes as plain data; `add` and `remove` come from line. */
export {
  group,
  nineSlice,
  sprite,
  tiling,
  updateCacheTexture,
  updateRenderGroup,
} from '../nodes'
export type {
  Common,
  Frame,
  Group,
  NineSlice,
  Node,
  Sprite,
  Tiling,
} from '../nodes'
/** `scene`: a canvas in an element, drawn every frame, cable and line given as values. */
export { scene } from '../scene'
export type {
  CanvasSize,
  Scene,
  SceneCable,
  SceneLine,
  SceneOptions,
} from '../scene'
