import { nameFromText } from '../markup/name-from-text'
import { Component } from './component'
import type { Child } from './element'
import { jsx } from './jsx-runtime'
import { withRules } from './with-rules'

/**
 * A picture with what makes it load well, from plain data: its variants as
 * `srcset`, its size (so the page doesn't jump when it arrives), lazy and
 * async loading, and a blurred placeholder behind it until it does. The
 * placeholder is a class rule written with `withRules` (in `<head>`, with
 * the page's nonce), not a `style` attribute, so a Content Security Policy
 * needs no `'unsafe-inline'` for it: only `img-src data:`, as the
 * placeholder is a `data:` URL.
 *
 *   <Img
 *     src="/media/pong-1280.webp"
 *     srcset={[{ url: '/media/pong-480.webp', width: 480 }, { url: '/media/pong-1280.webp', width: 1280 }]}
 *     sizes="(max-width: 600px) 100vw, 50vw"
 *     width={1280}
 *     height={720}
 *     alt="Pong's cabinet"
 *   />
 *
 * It takes data, from anywhere: windmill's `image()` gives exactly these
 * props (`<Img {...hero} sizes="100vw" alt="…" />`), and so can any
 * pipeline of the app's own. `loading` and `decoding` can be changed, and
 * any other attribute goes on the `<img>` as written. The picture that
 * matters most (the largest at the top) takes `fetchpriority="high"`, and
 * with it loads at once.
 */
export class Img extends Component<ImgProps> {
  static defaults: Partial<ImgProps> = { decoding: 'async' }

  template(): Child {
    const {
      src,
      srcset,
      sizes,
      width,
      height,
      alt,
      loading,
      decoding,
      fetchpriority,
      placeholder,
      class: classes,
      children,
      ...attributes
    } = this.props
    if (loading === 'lazy' && fetchpriority === 'high')
      throw new Error(
        'omino: <Img loading="lazy" fetchpriority="high"> asks to wait and to hurry at once. Leave out loading (high priority loads at once), or the priority',
      )
    const list = srcset?.length
      ? srcset.map(({ url, width }) => `${url} ${width}w`).join(', ')
      : undefined
    // the placeholder sits behind the picture, which covers it once loaded: a class of its own, named by the placeholder
    const name = placeholder ? nameFromText('omino-img', placeholder) : null
    const img = jsx('img', {
      src,
      srcset: list,
      sizes,
      width,
      height,
      alt,
      loading: loading ?? (fetchpriority === 'high' ? 'eager' : 'lazy'),
      decoding,
      fetchpriority,
      ...attributes,
      class: name ? [name, classes] : classes,
      children,
    })
    if (!name) return img
    const url = JSON.stringify(placeholder)
    return withRules(
      [`.${name} { background-image: url(${url}); background-size: cover }`],
      img,
    )
  }
}

export interface ImgProps {
  /** The picture's URL: the one browsers without `srcset` load, and the largest variant usually. */
  src: string
  /** Each variant's URL and its width in pixels, written as `srcset` (`url 480w, …`); none, none written. */
  srcset?: readonly { readonly url: string; readonly width: number }[]
  /** Which width the picture takes on the page, as `sizes` says it: needed with `srcset`, or browsers assume the whole window's. */
  sizes?: string
  /** The picture's size in pixels: the page keeps its place before it loads. */
  width: number
  height: number
  /** What the picture shows, for whoever can't see it; `''` for one that only decorates. */
  alt: string
  /** A small image as a URL (windmill's ThumbHash `data:` URL), shown behind the picture until it loads. */
  placeholder?: string | null
  /** `'lazy'` by default: loaded as it nears the screen. `'eager'` with `fetchpriority="high"`, or for any other at the top. */
  loading?: 'lazy' | 'eager'
  /** `'high'` for the picture that matters most, one or two per page (the largest at the top): asked for first, and at once. */
  fetchpriority?: 'high' | 'low' | 'auto'
  /** `'async'` by default: decoded without holding up the rest of the page. */
  decoding?: 'async' | 'sync' | 'auto'
  /** Classes of the picture's own, after the placeholder's. */
  class?: unknown
  [attribute: string]: unknown
}
