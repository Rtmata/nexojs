import { rgb } from '../color/css'
import type { ColorSource, Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { matrixOf } from './point'

/**
 * Every colour through a 5 × 4 matrix, as Pixi's `ColorMatrixFilter`:
 * change `matrix` yourself, or with the helpers (`sepia(film)`).
 */
export interface ColorMatrixFilter extends Filter {
  /**
   * 20 numbers, row by row: red, green, blue and alpha out, each from
   * red, green, blue, alpha in plus a constant. Colours are 0 to 1,
   * not premultiplied (the shader undoes and redoes it).
   */
  matrix: number[]
  /** How much of the change shows, 0 to 1: 0 leaves the colours as they were. */
  alpha: number
}

export interface ColorMatrixOptions extends FilterOptions {
  readonly matrix?: readonly number[]
  readonly alpha?: number
}

/**
 * Colours changed by a matrix, as Pixi's `ColorMatrixFilter`; the
 * identity (no change) by default.
 *
 *   const film = colorMatrix()
 *   sepia(film)
 *   photo.filters = [film]
 */
export function colorMatrix(
  options: ColorMatrixOptions = {},
): ColorMatrixFilter {
  const { matrix = IDENTITY, alpha = 1, ...rest } = options
  return { ...filterBase(rest), matrix: checkedMatrix(matrix), alpha, make }
}

/** The matrix as a new list of its 20 numbers, or it throws, naming it. */
function checkedMatrix(matrix: unknown): number[] {
  return matrixOf(matrix, 20, "colorMatrix's matrix")
}

function make(film: ColorMatrixFilter): FilterPlan {
  const uniforms = {
    uColorMatrix: checkedMatrix(film.matrix),
    uAlpha: film.alpha,
  }
  return { passes: [{ fragment: COLOR_MATRIX, uniforms }], padding: 0 }
}

/** `given`, or with `multiply` the filter's matrix times it, written into the filter. */
function load(film: ColorMatrixFilter, given: number[], multiply: boolean) {
  film.matrix = multiply ? multiplied(checkedMatrix(film.matrix), given) : given
}

/** `a` after `b`, as Pixi multiplies them: each 20 numbers, a 4 × 4 plus a column of constants. */
function multiplied(a: readonly number[], b: readonly number[]): number[] {
  return Array.from({ length: 20 }, (_, i) => {
    const [row, column] = [Math.floor(i / 5) * 5, i % 5]
    const sum = [0, 1, 2, 3].reduce(
      (s, k) => s + a[row + k]! * b[k * 5 + column]!,
      0,
    )
    return column === 4 ? sum + a[row + 4]! : sum
  })
}

/**
 * What the helpers that combine take (most do): `multiply` combines the new matrix with the
 * one already there instead of replacing it; false by default.
 *
 *   sepia(film, { multiply: true })
 */
interface HelperOptions {
  readonly multiply?: boolean
}

/** `colorTone`'s options: each left out takes Pixi's default; 0 is a value (black, or no tone). */
interface ColorToneOptions extends HelperOptions {
  /** 0.2 by default. */
  readonly desaturation?: number
  /** 0.15 by default. */
  readonly toned?: number
  /** 0xffe580 by default. */
  readonly lightColor?: ColorSource
  /** 0x338000 by default. */
  readonly darkColor?: ColorSource
}

/**
 * Brighter above 1, darker below.
 *
 *   brightness(film, { b: 1.5 })
 */
export function brightness(
  film: ColorMatrixFilter,
  { b, multiply = false }: HelperOptions & { readonly b: number },
): void {
  load(
    film,
    [b, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0],
    multiply,
  )
}

/**
 * Every colour multiplied by `color`: any `ColorSource`.
 *
 *   tint(film, { color: 0xff8800 })
 *   tint(film, { color: 'tomato' })
 */
export function tint(
  film: ColorMatrixFilter,
  { color, multiply = false }: HelperOptions & { readonly color: ColorSource },
): void {
  const [r, g, b] = rgb(color, 'glass')
  load(
    film,
    [r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0],
    multiply,
  )
}

/**
 * Grey: red, green and blue each the sum of the three times `scale`.
 *
 *   grayscale(film, { scale: 0.33 })
 */
export function grayscale(
  film: ColorMatrixFilter,
  { scale, multiply = false }: HelperOptions & { readonly scale: number },
): void {
  const s = scale
  load(
    film,
    [s, s, s, 0, 0, s, s, s, 0, 0, s, s, s, 0, 0, 0, 0, 0, 1, 0],
    multiply,
  )
}

/**
 * Grey by how bright each colour looks (30 % red, 60 % green, 10 % blue).
 *
 *   blackAndWhite(film)
 */
export function blackAndWhite(
  film: ColorMatrixFilter,
  { multiply = false }: HelperOptions = {},
): void {
  const row = [0.3, 0.6, 0.1, 0, 0]
  load(film, [...row, ...row, ...row, 0, 0, 0, 1, 0], multiply)
}

/**
 * Every hue turned by `rotation`, in radians (Pixi's `hue` takes degrees:
 * wrap a ported number in `radians()`).
 *
 *   hue(film, { rotation: radians(90) })
 */
export function hue(
  film: ColorMatrixFilter,
  { rotation, multiply = false }: HelperOptions & { readonly rotation: number },
): void {
  const [cos, sin, w] = [Math.cos(rotation), Math.sin(rotation), 1 / 3]
  const [same, plus, minus] = [
    cos + (1 - cos) * w,
    w * (1 - cos) + Math.sqrt(w) * sin,
    w * (1 - cos) - Math.sqrt(w) * sin,
  ]
  const turned = [same, minus, plus, 0, 0, plus, same, minus, 0, 0]
  load(film, [...turned, minus, plus, same, 0, 0, 0, 0, 0, 1, 0], multiply)
}

/**
 * More contrast above 0, less below.
 *
 *   contrast(film, { amount: 0.5 })
 */
export function contrast(
  film: ColorMatrixFilter,
  { amount, multiply = false }: HelperOptions & { readonly amount: number },
): void {
  const v = amount + 1
  const o = -0.5 * (v - 1)
  load(
    film,
    [v, 0, 0, 0, o, 0, v, 0, 0, o, 0, 0, v, 0, o, 0, 0, 0, 1, 0],
    multiply,
  )
}

/**
 * More saturated above 0, less below (-1 is grey).
 *
 *   saturate(film, { amount: 0.5 })
 */
export function saturate(
  film: ColorMatrixFilter,
  {
    amount = 0,
    multiply = false,
  }: HelperOptions & { readonly amount?: number } = {},
): void {
  const x = (amount * 2) / 3 + 1
  const y = (x - 1) * -0.5
  load(
    film,
    [x, y, y, 0, 0, y, x, y, 0, 0, y, y, x, 0, 0, 0, 0, 0, 1, 0],
    multiply,
  )
}

/**
 * No colour left: `saturate` at -1.
 *
 *   desaturate(film)
 */
export function desaturate(film: ColorMatrixFilter): void {
  saturate(film, { amount: -1 })
}

/**
 * Every colour to its opposite.
 *
 *   negative(film)
 */
export function negative(
  film: ColorMatrixFilter,
  { multiply = false }: HelperOptions = {},
): void {
  load(
    film,
    [-1, 0, 0, 1, 0, 0, -1, 0, 1, 0, 0, 0, -1, 1, 0, 0, 0, 0, 1, 0],
    multiply,
  )
}

/**
 * The brown of an old photograph.
 *
 *   sepia(film)
 */
export function sepia(
  film: ColorMatrixFilter,
  { multiply = false }: HelperOptions = {},
): void {
  load(film, [...SEPIA], multiply)
}

/**
 * The strong colours of Technicolor film.
 *
 *   technicolor(film)
 */
export function technicolor(
  film: ColorMatrixFilter,
  { multiply = false }: HelperOptions = {},
): void {
  load(film, [...TECHNICOLOR], multiply)
}

/**
 * The colours of a Polaroid photo.
 *
 *   polaroid(film)
 */
export function polaroid(
  film: ColorMatrixFilter,
  { multiply = false }: HelperOptions = {},
): void {
  load(film, [...POLAROID], multiply)
}

/**
 * Red and blue swapped.
 *
 *   toBGR(film)
 */
export function toBGR(
  film: ColorMatrixFilter,
  { multiply = false }: HelperOptions = {},
): void {
  load(
    film,
    [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0],
    multiply,
  )
}

/**
 * The colours of Kodachrome film.
 *
 *   kodachrome(film)
 */
export function kodachrome(
  film: ColorMatrixFilter,
  { multiply = false }: HelperOptions = {},
): void {
  load(film, [...KODACHROME], multiply)
}

/**
 * Brownish colours.
 *
 *   browni(film)
 */
export function browni(
  film: ColorMatrixFilter,
  { multiply = false }: HelperOptions = {},
): void {
  load(film, [...BROWNI], multiply)
}

/**
 * Faded, warm colours.
 *
 *   vintage(film)
 */
export function vintage(
  film: ColorMatrixFilter,
  { multiply = false }: HelperOptions = {},
): void {
  load(film, [...VINTAGE], multiply)
}

/**
 * Lights toned to `lightColor`, shadows to `darkColor` (any `ColorSource`);
 * each left out takes Pixi's default. 0 is a value: black, or no tone.
 *
 *   colorTone(film, { lightColor: 0xffe580, darkColor: 0x338000 })
 */
export function colorTone(
  film: ColorMatrixFilter,
  options: ColorToneOptions = {},
): void {
  const { desaturation = 0.2, toned = 0.15, multiply = false } = options
  const { lightColor = 0xffe580, darkColor = 0x338000 } = options
  const [lR, lG, lB] = rgb(lightColor, 'glass')
  const [dR, dG, dB] = rgb(darkColor, 'glass')
  const [light, dark] = [
    [lR, lG, lB, desaturation, 0],
    [dR, dG, dB, toned, 0],
  ]
  const last = [lR - dR, lG - dG, lB - dB, 0, 0]
  load(film, [0.3, 0.59, 0.11, 0, 0, ...light, ...dark, ...last], multiply)
}

/**
 * A night look, stronger with `intensity` (0.1 when left out; 0 is no change).
 *
 *   night(film, { intensity: 0.2 })
 */
export function night(
  film: ColorMatrixFilter,
  {
    intensity = 0.1,
    multiply = false,
  }: HelperOptions & { readonly intensity?: number } = {},
): void {
  const i = intensity
  load(
    film,
    [i * -2, -i, 0, 0, 0, -i, 0, i, 0, 0, 0, i, i * 2, 0, 0, 0, 0, 0, 1, 0],
    multiply,
  )
}

/**
 * A predator's heat vision, as strong as `amount`.
 *
 *   predator(film, { amount: 1 })
 */
export function predator(
  film: ColorMatrixFilter,
  { amount, multiply = false }: HelperOptions & { readonly amount: number },
): void {
  const scaled = PREDATOR.map((value) => value * amount)
  load(film, [...scaled, 0, 0, 0, 1, 0], multiply)
}

/**
 * Wild, psychedelic colours.
 *
 *   lsd(film)
 */
export function lsd(
  film: ColorMatrixFilter,
  { multiply = false }: HelperOptions = {},
): void {
  load(
    film,
    [
      2, -0.4, 0.5, 0, 0, -0.5, 2, -0.4, 0, 0, -0.4, -0.5, 3, 0, 0, 0, 0, 0, 1,
      0,
    ],
    multiply,
  )
}

/**
 * Back to the identity: colours as they were.
 *
 *   reset(film)
 */
export function reset(film: ColorMatrixFilter): void {
  load(film, [...IDENTITY], false)
}

const IDENTITY = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]

const SEPIA = [
  0.393, 0.7689999, 0.18899999, 0, 0, 0.349, 0.6859999, 0.16799999, 0, 0, 0.272,
  0.5339999, 0.13099999, 0, 0, 0, 0, 0, 1, 0,
]

const TECHNICOLOR = [
  1.9125277891456083, -0.8545344976951645, -0.09155508482755585, 0,
  0.046249425232852304, -0.3087833385928097, 1.7658908555458428,
  -0.10601743074722245, 0, -0.2758903984886823, -0.231103377548616,
  -0.7501899197440212, 1.847597816108189, 0, 0.12137623870388682, 0, 0, 0, 1, 0,
]

const POLAROID = [
  1.438, -0.062, -0.062, 0, 0, -0.122, 1.378, -0.122, 0, 0, -0.016, -0.016,
  1.483, 0, 0, 0, 0, 0, 1, 0,
]

const KODACHROME = [
  1.1285582396593525, -0.3967382283601348, -0.03992559172921793, 0,
  0.24991995145868634, -0.16404339962244616, 1.0835251566291304,
  -0.05498805115633132, 0, 0.09698983488904393, -0.16786010706155763,
  -0.5603416277695248, 1.6014850761964943, 0, 0.13972481597886063, 0, 0, 0, 1,
  0,
]

const BROWNI = [
  0.5997023498159715, 0.34553243048391263, -0.2708298674538042, 0,
  0.1860075629647401, -0.037703249837783157, 0.8609577587992641,
  0.15059552388459913, 0, -0.14497417640467167, 0.24113635128153335,
  -0.07441037908422492, 0.44972182064877153, 0, -0.029655197167024642, 0, 0, 0,
  1, 0,
]

const VINTAGE = [
  0.6279345635605994, 0.3202183420819367, -0.03965408211312453, 0,
  0.037848179746251466, 0.02578397704808868, 0.6441188644374771,
  0.03259127616149294, 0, 0.029265996770472907, 0.0466055556782719,
  -0.0851232987247891, 0.5241648018700465, 0, 0.020232119953863904, 0, 0, 0, 1,
  0,
]

/** The first three rows of Pixi's predator matrix, each scaled by `amount`. */
const PREDATOR = [
  11.224130630493164, -4.794486999511719, -2.8746118545532227, 0,
  0.40342438220977783, -3.6330697536468506, 9.193157196044922,
  -2.951810836791992, 0, -1.316135048866272, -3.2184197902679443,
  -4.2375030517578125, 7.476448059082031, 0, 0.8044459223747253,
]

/**
 * Pixi's colour matrix fragment: colours un-premultiplied, through the
 * matrix, mixed with the old by `uAlpha`, premultiplied again.
 */
const COLOR_MATRIX = `in vec2 vTextureCoord;
uniform sampler2D uTexture;
uniform float uColorMatrix[20];
uniform float uAlpha;
out vec4 finalColor;
void main() {
  vec4 color = texture(uTexture, vTextureCoord);
  if (uAlpha == 0.0) {
    finalColor = color;
    return;
  }
  if (color.a > 0.0) color.rgb /= color.a;
  vec4 result;
  result.r = uColorMatrix[0] * color.r + uColorMatrix[1] * color.g + uColorMatrix[2] * color.b + uColorMatrix[3] * color.a + uColorMatrix[4];
  result.g = uColorMatrix[5] * color.r + uColorMatrix[6] * color.g + uColorMatrix[7] * color.b + uColorMatrix[8] * color.a + uColorMatrix[9];
  result.b = uColorMatrix[10] * color.r + uColorMatrix[11] * color.g + uColorMatrix[12] * color.b + uColorMatrix[13] * color.a + uColorMatrix[14];
  result.a = uColorMatrix[15] * color.r + uColorMatrix[16] * color.g + uColorMatrix[17] * color.b + uColorMatrix[18] * color.a + uColorMatrix[19];
  vec3 rgb = mix(color.rgb, result.rgb, uAlpha);
  finalColor = vec4(rgb * result.a, result.a);
}`
