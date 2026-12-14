import { defined, insideOf, type Panel } from './panel'
import { attributeOf, type Param, type ParamsOf } from './params'
import { PANEL_ATTRIBUTE } from './vocabulary'

type AnyPanel = Panel<any>

/** A panel's params, from its schema. */
export type PanelParams<P> = P extends Panel<infer S> ? ParamsOf<S> : never

/** Attributes for an element, as JSX takes them. */
export type Markup = Record<string, string | true>

type Schema = Record<string, Param<unknown>>

/**
 * The names markup uses, given once: `attach(root, panels, …)` reads
 * them and `markup` writes them, typed by the key.
 *
 *   const panels = registry({ gallery, tabs })
 *   <section {...panels.markup({ gallery: { start: 2 } })}>
 */
export class PanelRegistry<R extends Record<string, AnyPanel>> {
  constructor(readonly panels: R) {}

  /**
   * The attributes for one panel or several: `markup({ gallery: { start: 2 }, tabs: {} })`.
   * A panel (or a value) given as `undefined` is not given: it isn't written.
   */
  markup(panels: { [K in keyof R]?: Partial<PanelParams<R[K]>> }): Markup {
    const given = Object.entries(defined(panels)) as [string, object][]
    const attributes: Markup = {
      [PANEL_ATTRIBUTE]: given.map(([name]) => name).join(' '),
    }
    for (const [name, values] of given) {
      // Each value as `data-<name>-<key>`, written by its own parser
      const schema = (insideOf(this.panels[name])?.params ?? {}) as Schema
      for (const [key, value] of Object.entries(defined(values))) {
        const text = schema[key]?.write(value) // null (or no parser) leaves it out
        if (text != null) attributes[attributeOf(name, key)] = text
      }
    }
    return attributes
  }
}

/* @__NO_SIDE_EFFECTS__ */
export function registry<R extends Record<string, AnyPanel>>(
  panels: R,
): PanelRegistry<R> {
  return new PanelRegistry(panels)
}
