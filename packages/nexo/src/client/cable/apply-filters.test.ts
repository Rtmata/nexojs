/** applyFilters' and prepareFilters' types: what each takes, checked by the compiler. */
import { expect, test } from 'bun:test'
import type { Filter, FilterPlan } from '../line/nodes'
import { prepareFilters } from './apply-filters'
import type { Cable } from './cable'
import type { Texture } from './texture'

test("prepareFilters takes a filter's plan as the filter makes it, whatever its textures", () => {
  // never run: only compiled (`bun run check`)
  const compiles = (gpu: Cable, filter: Filter, own: FilterPlan<Texture>) => {
    prepareFilters(gpu, [filter.make(filter), own]) // glass's make gives a plan over line's TextureLike
    // @ts-expect-error a plan is passes, not a bare shader
    prepareFilters(gpu, [{ fragment: 'void main() {}' }])
  }
  expect(compiles).toBeFunction()
})
