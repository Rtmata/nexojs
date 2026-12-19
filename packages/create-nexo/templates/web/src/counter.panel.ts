import { panel } from '@nexoamigos/nexo/panel/core'
import * as param from '@nexoamigos/nexo/panel/params'

/**
 * A count that goes up by one with each click of its button, from
 * `data-counter-start`, shown in its `<output>`:
 *
 *   <p data-panel="counter" data-counter-start="0">
 *     <button type="button">Add one</button> <output>0</output>
 *   </p>
 */
export const counter = panel({
  params: { start: param.number(0) },
  connect: (el, { start }) => {
    const output = el.querySelector('output')
    if (!output) throw new Error('counter: needs an <output> to show the count')
    output.value = String(start)
    return { output, count: start }
  },
  events: {
    'click button': (_event, ctx) => {
      ctx.count += 1
      ctx.output.value = String(ctx.count)
    },
  },
})
