import { registry } from '@nexoamigos/nexo/panel/core'
import { counter } from './counter.panel'

/** The panels markup can name: pages write them with `panels.markup(…)`, client.ts connects them. */
export const panels = registry({ counter })
