import { panel } from '../panel'
import { number, oneOf } from '../params'

/**
 * What `dragPanel` needs from a drag piece, as a value: theater's `drag`
 * fits as it is. panel imports no motion module.
 */
export type DragPiece = (
  el: HTMLElement,
  options: {
    axis: 'x' | 'y' | 'both'
    bounds: { min: number; max: number }
    elastic: number
    release: { inertia: { snap?: (value: number) => number } }
    signal: AbortSignal
  },
) => unknown

/**
 * Drag: the element follows the pointer and flings with inertia — the
 * drag piece given (theater's `drag`) underneath. `data-drag-axis` (`x`,
 * `y`, `both`), `-min` / `-max` (px from where it starts), `-elastic`
 * (0.35), `-snap` (a grid step in px; 0 for none). Give the same moves
 * buttons too (WCAG 2.5.7).
 *
 *   import { drag } from '@nexoamigos/nexo/theater/drag'
 *   registry({ drag: dragPanel(drag) })
 *   <ul data-panel="drag" data-drag-axis="x" data-drag-min="-4000" data-drag-max="0" data-drag-snap="220">
 */
export function dragPanel(drag: DragPiece) {
  return panel({
    params: DRAG_PARAMS,
    connect(el, { axis, min, max, elastic, snap }, { signal }) {
      const release = { inertia: snap > 0 ? { snap: snapTo(snap) } : {} }
      const bounds = { min, max }
      drag(el as HTMLElement, { axis, bounds, elastic, release, signal })
    },
  })
}

const DRAG_PARAMS = {
  axis: oneOf(['x', 'y', 'both'], 'both'),
  min: number(-Infinity),
  max: number(Infinity),
  elastic: number(0.35),
  snap: number(0),
}

/** Rounds a resting place to the grid. */
const snapTo = (step: number) => (value: number) =>
  Math.round(value / step) * step
