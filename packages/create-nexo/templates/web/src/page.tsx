import { base, reset } from '@nexoamigos/nexo/glyph'
import { Component } from '@nexoamigos/nexo/omino'
import { box, column, tokens } from './styles'

/**
 * The frame every page sits in, with the site's styles. `asset` gives a
 * file's URL: its own path in development, the build's hashed copy in
 * production.
 */
export class Page extends Component<{
  asset: (path: string) => string
  title: string
}> {
  static styles = [reset, tokens, base(tokens), column, box]

  template() {
    return (
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{this.props.title}</title>
          <script
            type="module"
            src={this.props.asset('/app.js')}
            data-bridge-track
          ></script>
        </head>
        <body class={column()}>{this.props.children}</body>
      </html>
    )
  }
}
