import type { Child } from './element'
import { Renderer } from './renderer'
import { SegmentPicker } from './segment'
import { PageSheets } from './styles'

/**
 * What a page may hand every component's `template(context)`.
 * Empty by default; describe yours once, with TypeScript's interface merging:
 *
 *   declare module '@nexoamigos/nexo/omino' {
 *     interface RenderContext { lang: 'en' | 'es'; link: Link<'en' | 'es'> }
 *   }
 *
 * Once it has fields, every `render()` must pass them (the compiler checks).
 */
export interface RenderContext {}

/** `render()` options: a normal `ResponseInit`, plus the optional `context` and `only`. */
export type RenderOptions = ResponseInit & {
  /**
   * Answer with these `<Segment>`s only, no doctype, in this order: what
   * bridge asks for with `?_segment=` (an empty list asks for the whole
   * page), after the page's `<title>`, which bridge gives the tab when the
   * segments change the page. The whole page is still rendered; a name the
   * page lacks adds nothing, and a document (an `<html>`) with none of
   * them answers whole, as bridge takes it.
   */
  only?: readonly string[]
  /**
   * The request's nonce (`ctx.nonce`), written on every `<style>` omino
   * puts in the page for its components' CSS, so a Content Security Policy
   * that names it lets them in.
   */
  nonce?: string
} & ({} extends RenderContext
    ? { context?: RenderContext }
    : { context: RenderContext })

/**
 * Render a page and answer with it: `<!doctype html>`, the HTML, and an
 * HTML content type (unless `options.headers` sets its own).
 *
 *   router.get('/', () => render(<HomePage />))
 *   router.notFound(() => render(<LostRoom />, { status: 404 }))
 *
 * Data reaches components through props. For data every component of the
 * page may need (the language, a link builder), `context` is an optional
 * shortcut: every component's `template(context)` receives it, without each
 * level passing it down. It comes only from this call, so it's traceable:
 *
 *   render(<LostRoom />, { status: 404, context: { lang, t } })
 *
 * Once an app declares required `RenderContext` fields, every `render()`
 * must pass them (the compiler checks), so apps usually wrap it once.
 * Every component gets this very object, as given (a class instance keeps
 * its methods): treat it as read-only, as its type says.
 */
export async function render(
  tree: Child,
  ...[options]: {} extends RenderContext
    ? [options?: RenderOptions]
    : [options: RenderOptions]
): Promise<Response> {
  const {
    context,
    only,
    nonce,
    ...init
  }: ResponseInit & {
    context?: RenderContext
    only?: readonly string[]
    nonce?: string
  } = options ?? {}
  const html = await documentOrSegments(tree, context, only, nonce)
  return new Response(html, { ...init, headers: htmlHeaders(init.headers) })
}

/**
 * The whole document with its doctype, or just the segments asked for,
 * after the page's `<title>` when its head has one. A document (an
 * `<html>`) with none of them, as a link in a segment leading to another
 * kind of page, answers whole: it is rendered already, and bridge takes a
 * whole page as it is instead of asking again. A fragment with none of
 * them stays empty: bridge then brings its page another way.
 */
async function documentOrSegments(
  tree: Child,
  context: RenderContext = EMPTY_CONTEXT,
  only: readonly string[] | undefined,
  nonce: string | undefined,
): Promise<string> {
  const picker = only?.length ? new SegmentPicker(only) : undefined
  const sheets = new PageSheets(nonce)
  const renderer = new Renderer(context, { picker, sheets })
  const html = await renderer.page(tree)
  const isWholeDocument = /^<html[\s>]/i.test(html)
  if (picker && (picker.foundAny() || !isWholeDocument)) {
    const title = picker.foundAny() ? titleIn(html) : ''
    return renderer.sheets.into(title + picker.html())
  }
  return '<!doctype html>' + renderer.sheets.into(html)
}

/** The `<title>` of the page's `<head>`, as rendered; '' without one (an `<svg>`'s title in the body isn't the page's). */
function titleIn(html: string): string {
  const head = /<head[\s>][\s\S]*?<\/head>/i.exec(html)?.[0] ?? ''
  return /<title[\s>][\s\S]*?<\/title>/i.exec(head)?.[0] ?? ''
}

function htmlHeaders(given: HeadersInit | undefined): Headers {
  const headers = new Headers(given)
  if (!headers.has('content-type'))
    headers.set('content-type', 'text/html; charset=utf-8')
  return headers
}

/**
 * The context of `render()` called without one: empty, so optional fields
 * read as undefined. Only reachable while `RenderContext` has no required
 * fields (the compiler demands a context otherwise), hence the cast.
 */
const EMPTY_CONTEXT = Object.freeze({}) as RenderContext
