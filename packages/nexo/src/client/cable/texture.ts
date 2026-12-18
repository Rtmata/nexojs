import { keep, type Cable } from './cable'

/** What a texture can be made from: anything the browser can upload. */
export type TextureSource = TexImageSource

/**
 * How a texture is sampled: `nearest` keeps pixel art sharp, `linear`
 * smooths, `sharp` is sharp-bilinear (RetroArch's): each texel drawn as
 * a block of the whole screen pixels it covers, only the pixel left over
 * at its edge blended. Pixel art scaled by 2.5 stays even and sharp,
 * where `nearest` makes uneven blocks and `linear` blurs. `sharp` is read
 * by a batch's `sampleTexture`; elsewhere it samples as `linear`.
 */
export type ScaleMode = 'nearest' | 'linear' | 'sharp'

/** Past its edge: `clamp` repeats the edge pixel, `repeat` tiles, `mirror` tiles flipped. */
export type Wrap = 'clamp' | 'repeat' | 'mirror'

export interface TextureOptions {
  readonly scaleMode?: ScaleMode
  /** Past its edge, both ways: `clamp` by default. */
  readonly wrap?: Wrap
  /** Past its left and right edges, apart from `wrap`: a texture that repeats across only. */
  readonly wrapS?: Wrap
  /** Past its top and bottom edges, apart from `wrap`: a texture that repeats down only. */
  readonly wrapT?: Wrap
  /** Smaller copies made with the texture, for when it's drawn much smaller than its size: no shimmer or moiré. */
  readonly mipmaps?: boolean
  /**
   * How many of its pixels make one scene pixel, as Pixi's
   * `TextureSource.resolution`: 1 by default; an atlas's `resolution` (0.5
   * for a sheet packed at half size), or 2 for an SVG loaded at twice its
   * size. A scene draws it at its size over this, kept with the texture.
   */
  readonly resolution?: number
  readonly signal?: AbortSignal
}

/** An image on the GPU, its size in pixels. */
export interface Texture {
  /** Made again from what it shows on its first use after a lost context comes back. */
  handle: WebGLTexture
  readonly width: number
  readonly height: number
  /** How many of its pixels make one scene pixel: 1 unless made with another (a framebuffer's too). */
  readonly resolution: number
  /** Whether its smaller copies are kept, remade on every `upload`. */
  readonly mipmaps: boolean
  /** How it is sampled: a batch reads `sharp` ones its own way. */
  readonly scaleMode: ScaleMode
  /** How it is read past its left and right edges, and past its top and bottom. */
  readonly wrapS: Wrap
  readonly wrapT: Wrap
  /**
   * Whether its rows run bottom up, as the surface's do: true only for a
   * framebuffer's made without `topRowFirst`. An image's, and a
   * `topRowFirst` framebuffer's, have their top row first: upright as a
   * picture. What reads or copies rows (a pass, `upscale`,
   * `copyToTexture`, a draw into its framebuffer) follows it.
   */
  readonly rowsBottomUp: boolean
}

/**
 * An image, canvas, video frame or pixels on the GPU, premultiplied as
 * `cable` says. `{ width, height }` makes an empty one. Freed with the
 * context, or with `signal`. It keeps its source (the last one
 * `upload` gave): after a lost context comes back, it is uploaded again
 * on the texture's next use. An empty one comes back empty.
 *
 *   const image = texture(gpu, bitmap, { scaleMode: 'nearest' })
 *   const hero = texture(gpu, atlas.image, { resolution: atlas.resolution })
 */
export function texture(
  gpu: Cable,
  source: TextureSource | { readonly width: number; readonly height: number },
  options: TextureOptions = {},
): Texture {
  return madeTexture(gpu, source, options, { rowsBottomUp: false })
}

/** `texture`, and which way its rows run: a framebuffer's colour is made here too, so it is the same object cable remakes. */
export function madeTexture(
  gpu: Cable,
  source: Parameters<typeof texture>[1],
  options: TextureOptions,
  rows: { readonly rowsBottomUp: boolean },
): Texture {
  const { gl } = gpu
  {
    // past the GPU's most pixels on a side, WebGL makes nothing and says
    // nothing: the texture would draw black. A lost context answers null
    const most = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number | null
    const { width, height } = sizeOf(source)
    if (most !== null && (width > most || height > most))
      throw new Error(
        `cable: a texture of ${width}×${height} pixels is larger than this GPU allows (${most} on a side); make it smaller, or split it`,
      )
  }
  const { mipmaps = false, scaleMode = 'linear', wrap = 'clamp' } = options
  const { wrapS = wrap, wrapT = wrap, resolution = 1 } = options
  if (!(Number.isFinite(resolution) && resolution > 0))
    throw new Error(
      `cable: a texture's resolution is ${resolution}; it's how many of its pixels make one scene pixel, a number above 0 (1 by default)`,
    )
  const reading = { mipmaps, scaleMode, wrapS, wrapT, resolution }
  const made: Texture = {
    handle: gl.createTexture()!,
    ...reading,
    ...rows,
    ...sizeOf(source),
  }
  const fill = () => {
    // the pixels it keeps, read as asked
    const kept = gpu.kept.textureSources.get(made) ?? source
    upload(gl, made.handle, kept)
    sampling(gl, { ...options, wrapS, wrapT })
    if (mipmaps && isSource(kept)) gl.generateMipmap(gl.TEXTURE_2D)
  }
  fill()
  keep(gpu, made, {
    remake: () => {
      made.handle = gl.createTexture()!
      fill()
    },
    free: () => gl.deleteTexture(made.handle),
    signal: options.signal,
  })
  return made
}

/** The pixels, or room for `width × height` of them when there are none yet. */
function upload(
  gl: WebGL2RenderingContext,
  handle: WebGLTexture,
  source: Parameters<typeof texture>[1],
): void {
  const { RGBA, UNSIGNED_BYTE: BYTE, TEXTURE_2D: T } = gl
  gl.bindTexture(T, handle)
  if (isSource(source)) {
    gl.texImage2D(T, 0, RGBA, RGBA, BYTE, source)
  } else {
    const { width: w, height: h } = source
    gl.texImage2D(T, 0, RGBA, w, h, 0, RGBA, BYTE, null)
  }
}

/** `sharp` samples linearly: the blend at a texel's edge is what makes it sharp-bilinear. */
const MODES = { nearest: 'NEAREST', linear: 'LINEAR', sharp: 'LINEAR' } as const
const WRAPS = {
  clamp: 'CLAMP_TO_EDGE',
  repeat: 'REPEAT',
  mirror: 'MIRRORED_REPEAT',
} as const

function sampling(
  gl: WebGL2RenderingContext,
  options: TextureOptions & { readonly wrapS: Wrap; readonly wrapT: Wrap },
): void {
  const mode = options.scaleMode ?? 'linear'
  const minify = options.mipmaps ? MIPMAPPED[mode] : MODES[mode]
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl[minify])
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl[MODES[mode]])
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl[WRAPS[options.wrapS]])
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl[WRAPS[options.wrapT]])
}

/** Shrinking with mipmaps blends between sizes; up close `scaleMode` still decides (nearest keeps pixel art hard). */
const MIPMAPPED = {
  nearest: 'NEAREST_MIPMAP_LINEAR',
  linear: 'LINEAR_MIPMAP_LINEAR',
  sharp: 'LINEAR_MIPMAP_LINEAR',
} as const

/**
 * One of the platform's sources of pixels, not a size alone: anything
 * else with a width and a height (a literal, a measured `DOMRect`)
 * makes an empty texture. Known by its type's tag, not `instanceof`:
 * an image or a canvas of another document (an iframe's, a popup's)
 * has its own window's constructors, and the same tag.
 */
function isSource(
  source: Parameters<typeof texture>[1],
): source is TextureSource {
  return SOURCE_TAGS.includes(Object.prototype.toString.call(source))
}

/** The tag of every kind of `TextureSource`, as `Object.prototype.toString` gives it. */
const SOURCE_TAGS = [
  '[object ImageBitmap]',
  '[object ImageData]',
  '[object HTMLImageElement]',
  '[object HTMLCanvasElement]',
  '[object HTMLVideoElement]',
  '[object OffscreenCanvas]',
  '[object VideoFrame]',
]

/**
 * The size it uploads at: a video frame's shown size, a video's or an
 * image's own pixels (none before they load), else its width and height.
 */
export function sizeOf(source: Parameters<typeof texture>[1]): {
  width: number
  height: number
} {
  if ('displayWidth' in source)
    return { width: source.displayWidth, height: source.displayHeight }
  if ('videoWidth' in source)
    return { width: source.videoWidth, height: source.videoHeight }
  if ('naturalWidth' in source)
    return { width: source.naturalWidth, height: source.naturalHeight }
  const { width, height } = source
  return { width, height }
}
