/**
 * The contract every graphics module's nodes keep with line, as tests a
 * module runs on its own nodes: they start with line's shared fields at
 * their defaults (the compiler checks the shape; this checks the values),
 * and line's `add` and `remove` take them.
 */
import { expect, test } from 'bun:test'
import type { Common, Parent } from './nodes'
import { add, remove } from './tree'

/** A module's node, as line sees it: the shared fields and a kind. */
export type LineNode = Common & { readonly kind: string }

/** line's shared fields as every new node has them. */
export const SHARED_DEFAULTS: Common = {
  label: null,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  originX: 0,
  originY: 0,
  pivotX: 0,
  pivotY: 0,
  alpha: 1,
  visible: true,
  zIndex: 0,
  blendMode: 'inherit',
  mask: null,
  filters: [],
  filterArea: null,
  eventMode: 'passive',
  cursor: null,
  hitArea: null,
  interactiveChildren: true,
  cullable: false,
  cullableChildren: true,
  listeners: {},
}

/**
 * Runs the contract on each of a module's node makers, with one of its
 * parents (a group) to put them in.
 *
 *   keepsLineContract('island', { sprite: () => sprite(box) }, () => group())
 */
export function keepsLineContract(
  module: string,
  makers: Record<string, () => LineNode>,
  parent: () => Parent<object>,
): void {
  for (const [name, make] of Object.entries(makers)) {
    test(`${module}: ${name} starts with line's shared fields`, () =>
      startsShared(make))
    test(`${module}: ${name} goes in and out with line's add and remove`, () =>
      goesInAndOut(make, parent))
  }
}

function startsShared(make: () => LineNode): void {
  const node = make()
  expect(node).toMatchObject(SHARED_DEFAULTS)
  expect(typeof node.kind).toBe('string')
}

function goesInAndOut(
  make: () => LineNode,
  parent: () => Parent<object>,
): void {
  const [holder, node] = [parent(), make()]
  add(holder, node, { signal: new AbortController().signal })
  expect(holder.children).toEqual([node])
  remove(holder, node)
  expect(holder.children).toEqual([])
}
