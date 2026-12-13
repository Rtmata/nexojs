import { nameFromText } from '../markup/name-from-text'
import { Component } from './component'
import type { Child } from './element'
import { jsx } from './jsx-runtime'

/**
 * Rules only this markup needs — a view-transition name per item, a bar's
 * share of a total — written with the page's other CSS instead of a
 * `style` attribute: one page-wide sheet, named by a hash of its rules (the
 * same rules, one sheet per page), in `<head>` with the page's nonce, or,
 * built ahead of time, its hash; in the browser, a constructed sheet. A
 * Content Security Policy then needs no `'unsafe-inline'` for them. `<Img>`
 * writes its placeholder so.
 *
 *   withRules(
 *     games.map((game) => `.game-${game.id} { view-transition-name: game-${game.id} }`),
 *     <ol>{games.map((game) => <li class={`game-${game.id}`}>{game.title}</li>)}</ol>,
 *   )
 */
export function withRules(rules: readonly string[], child: Child): Child {
  const css = [...new Set(rules)].join('\n')
  const styles = [
    { name: nameFromText('omino-rules', css), css, whileUsed: true },
  ]
  // omino writes a component's sheets with the page's CSS: a component for this one sheet carries it there
  class Rules extends Component {
    static styles = styles
    template(): Child {
      return this.props.children
    }
  }
  return jsx(Rules, { children: child })
}
