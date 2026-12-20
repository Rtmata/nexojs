import { boat, route } from '@nexoamigos/nexo/boat'
import { segmentsOf } from '@nexoamigos/nexo/bridge'
import { keep } from '@nexoamigos/nexo/keep'
import { render, Segment } from '@nexoamigos/nexo/omino'
import { Page } from './page'
import { panels } from './panels'
import { box } from './styles'

export const home = route('home', '/')

const router = boat().get(home, {
  // Answered on each request, never built ahead: the name comes from the
  // form, as `/?name=Ana`.
  load: (ctx) => ctx.url.searchParams.get('name')?.trim() ?? '',
  page: (name, ctx) =>
    render(
      <Page asset={ctx.asset} title="Nexo">
        <h1>Hello from Nexo</h1>
        {/* Without JavaScript the form loads the whole page. With bridge
            only the greeting is asked for and swapped: the rest of the
            page stays as it is, the counter's count too. */}
        <form
          action={home.href()}
          method="get"
          data-bridge-target="greeting"
          data-bridge-history="replace"
        >
          <label for="name">Your name</label>
          <input id="name" name="name" autocomplete="name" value={name} />
          <button>Greet</button>
        </form>
        {/* bridge replaces the segment whole, so the status region that
            announces the new greeting to screen readers sits around it */}
        <div role="status">
          <Segment name="greeting">
            <p>Hello, {name || 'world'}!</p>
          </Segment>
        </div>
        <p class={box()} {...panels.markup({ counter: { start: 0 } })}>
          <button type="button">Add one</button>
          <output>0</output>
        </p>
      </Page>,
      // bridge asks with `?_segment=greeting`: then only that segment
      { only: segmentsOf(ctx.url) },
    ),
})

/** The server: dev.ts, main.ts and build.ts all start from it. */
export const server = keep({
  router,
  scripts: { entry: './src/client.ts', at: '/app.js' },
})
