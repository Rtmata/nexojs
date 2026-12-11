import { Component } from './component'
import type { Child } from './element'
import { jsx } from './jsx-runtime'
import type { PageSheet } from './styles'

/**
 * A picture with what makes it load well, from plain data: its variants as
 * `srcset`, its size (so the page doesn't jump when it arrives), lazy and
 * async loading, and a blurred placeholder behind it until it does. The
 * placeholder is a class rule omino writes with the page's other CSS (in
 * `<head>`, with the page's nonce), not a `style` attribute, so a Content
 * Security Policy needs no `'unsafe-inline'` for it: only `img-src data:`,
 * as the placeholder is a `data:` URL.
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
 * any other attribute goes on the `<img>` as written.
 */
export class Img extends Component<ImgProps> {
  static defaults: Partial<ImgProps> = { loading: 'lazy', decoding: 'async' }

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
      placeholder,
      class: classes,
      children,
      ...attributes
    } = this.props
    const list = srcset?.length
      ? srcset.map(({ url, width }) => `${url} ${width}w`).join(', ')
      : undefined
    // the placeholder sits behind the picture, which covers it once loaded: a rule of its own, named by the placeholder
    const sheet = placeholder ? placeholderSheet(placeholder) : null
    const img = jsx('img', {
      src,
      srcset: list,
      sizes,
      width,
      height,
      alt,
      loading,
      decoding,
      ...attributes,
      class: sheet ? [sheet.name, classes] : classes,
      children,
    })
    if (!sheet) return img
    // omino writes a component's sheets with the page's CSS: a component for this one sheet carries it there
    const styles = [sheet]
    class Placeholder extends Component {
      static styles = styles
      template(): Child {
        return this.props.children
      }
    }
    return jsx(Placeholder, { children: img })
  }
}

/** The rule that shows a placeholder behind a picture, named by a hash of it, so pictures sharing one share the rule. */
function placeholderSheet(placeholder: string): PageSheet {
  let hash = 0x811c9dc5 // FNV-1a, 32 bits: a name, not a secret
  for (let at = 0; at < placeholder.length; at++)
    hash = Math.imul(hash ^ placeholder.charCodeAt(at), 0x01000193)
  const name = `omino-img-${(hash >>> 0).toString(36)}`
  const url = JSON.stringify(placeholder)
  return {
    name,
    css: `.${name} { background-image: url(${url}); background-size: cover }`,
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
  /** `'lazy'` by default: loaded as it nears the screen. `'eager'` for the one at the top. */
  loading?: 'lazy' | 'eager'
  /** `'async'` by default: decoded without holding up the rest of the page. */
  decoding?: 'async' | 'sync' | 'auto'
  /** Classes of the picture's own, after the placeholder's. */
  class?: unknown
  [attribute: string]: unknown
}
