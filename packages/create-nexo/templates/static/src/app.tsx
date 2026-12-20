import { boat, route } from '@nexoamigos/nexo/boat'
import { keep } from '@nexoamigos/nexo/keep'
import { render } from '@nexoamigos/nexo/omino'
import { Page } from './page'
import { panels } from './panels'
import { box } from './styles'

export const home = route('home', '/')

export const router = boat().get(home, {
  page: (ctx) =>
    render(
      <Page asset={ctx.asset} title="Nexo">
        <h1>Hello from Nexo</h1>
        <p>
          This page is written to a file by <code>bun run build</code>: any
          static host can serve it.
        </p>
        <p class={box()} {...panels.markup({ counter: { start: 0 } })}>
          <button type="button">Add one</button>
          <output>0</output>
        </p>
      </Page>,
    ),
  // Written once, at build time, as dist/public/index.html
  prerender: true,
})

/** The server: dev.ts and main.ts serve with it, build.ts writes its pages to files. */
export const server = keep({
  router,
  scripts: { entry: './src/client.ts', at: '/app.js' },
})
