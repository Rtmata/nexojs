/**
 * What would let a style value end its declaration, or reach into the
 * next one, read token by token as browsers read it: a port of CSS
 * Syntax Level 3's tokenizer (https://www.w3.org/TR/css-syntax-3/#tokenization),
 * §4.3, after the preprocessing of §3.3. Only the shape matters here: a
 * token is just its kind; a name is read only to tell `url(` from any
 * other function. Refused: a `;`, `{` or `}` outside every block and
 * function, a bad quoted text or a bad url anywhere, and a quoted text,
 * url, comment, block, function or escape still open at the end (once declarations are joined
 * with `; `, the next one would fall inside it). `null` when the value is
 * one declaration's, whatever it holds.
 *
 *   declarationProblem('url("a;b.png")')  // null
 *   declarationProblem('red; color: blue') // "a ';', '{' or '}' …"
 */
export function declarationProblem(value: string): string | null {
  const tokens = new Tokenizer(preprocessed(value))
  const closers: Closer[] = []
  for (;;) {
    const token = tokens.next()
    if (token === 'eof') break
    if (token === 'bad-string') return BAD_STRING
    if (token === 'bad-url') return BAD_URL
    if (token === 'unclosed') return UNCLOSED
    // a block or a function runs to its own closer; any other closer inside it is one of its values (§5.4.8 consume a simple block)
    if (token === '(' || token === 'function') closers.push(')')
    else if (token === '[') closers.push(']')
    else if (token === '{' && closers.length > 0) closers.push('}')
    else if (token === closers.at(-1)) closers.pop()
    else if (closers.length > 0) continue
    else if (token === ';' || token === '{' || token === '}') return ENDS_IT
  }
  if (closers.length > 0 || tokens.endedInEscape) return UNCLOSED
  return null
}

const ENDS_IT =
  "a ';', '{' or '}' that would end the declaration and start another. Give each property its own key; inside quotes, url(…) or a function they are fine"
const BAD_STRING =
  'a line break inside quotes: CSS ends the quoted text there, so what follows can end the declaration. Take it out, or write it escaped (\\a)'
const BAD_URL =
  "an unquoted url(…) holding a quote, a '(', a space inside it, or a character it can't: CSS drops it up to its first ')', so what follows can end the declaration. Write the URL in quotes"
const UNCLOSED =
  "a quoted text, a url(…), a comment, a function, a block or an escape ('\\') still open at its end: the next declaration would fall inside it. Close it"

/** What ends a block or a function: the stack `declarationProblem` keeps. */
type Closer = ')' | ']' | '}'

/** What the tokenizer tells apart: the tokens that open, close or end something, the bad ones, and everything else. */
type Token =
  | 'eof'
  | ';'
  | '('
  | ')'
  | '['
  | ']'
  | '{'
  | '}'
  | 'function'
  | 'bad-string'
  | 'bad-url'
  | 'unclosed'
  | 'other'

/** §3.3: CR LF, CR and FF become LF; NUL and a lone surrogate become U+FFFD. */
function preprocessed(value: string): string {
  return value
    .toWellFormed()
    .replace(/\r\n?|\f/g, '\n')
    .replaceAll('\0', '\uFFFD')
}

/** Reads per UTF-16 unit, as `text[at]` does: both halves of a surrogate pair are past ASCII, so an astral code point reads as two ident code points of the same token (§3.3's preprocessing took the lone ones out). */
class Tokenizer {
  readonly #text: string
  /** Index of the next code point to consume: the spec's current input code point is at `at - 1` (offset -1 in the checks below, 0 being its next), and `this.at--` reconsumes it. */
  #at = 0
  /** The text ended right after a `\` outside quotes: that escape would take the next declaration's first character. */
  endedInEscape = false

  constructor(text: string) {
    this.#text = text
  }

  /** §4.3.1 consume a token. */
  next(): Token {
    if (this.#comments() === 'unclosed') return 'unclosed'
    const c = this.#text[this.#at]
    if (c === undefined) return 'eof'
    this.#at++
    if (isWhitespace(c)) {
      while (isWhitespace(this.#text[this.#at])) this.#at++
      return 'other'
    }
    if (c === '"' || c === "'") return this.#string(c)
    if (c === '#') {
      // a hash token, else a delim
      if (isIdentCodePoint(this.#text[this.#at]) || this.#validEscape(0))
        this.#identSequence()
      return 'other'
    }
    if (c === '(' || c === ')' || c === '[' || c === ']') return c
    if (c === '{' || c === '}' || c === ';') return c
    if (c === '+' || c === '.') {
      if (!this.#startsNumber(-1)) return 'other'
      this.#at--
      return this.#numeric()
    }
    if (c === '-') {
      if (this.#startsNumber(-1)) {
        this.#at--
        return this.#numeric()
      }
      if (this.#text.startsWith('->', this.#at)) {
        this.#at += 2 // a CDC token
        return 'other'
      }
      if (!this.#startsIdentSequence(-1)) return 'other'
      this.#at--
      return this.#identLike()
    }
    if (c === '<') {
      if (this.#text.startsWith('!--', this.#at)) this.#at += 3 // a CDO token
      return 'other'
    }
    if (c === '@') {
      // an at-keyword token, else a delim
      if (this.#startsIdentSequence(0)) this.#identSequence()
      return 'other'
    }
    if (c === '\\') {
      if (!this.#validEscape(-1)) return 'other' // a parse error: a delim
      this.#at--
      return this.#identLike()
    }
    if (isDigit(c)) {
      this.#at--
      return this.#numeric()
    }
    if (isIdentStart(c)) {
      this.#at--
      return this.#identLike()
    }
    return 'other'
  }

  /** §4.3.2 consume comments: one left open runs to the end. */
  #comments(): 'closed' | 'unclosed' {
    while (this.#text.startsWith('/*', this.#at)) {
      const end = this.#text.indexOf('*/', this.#at + 2)
      if (end === -1) {
        this.#at = this.#text.length
        return 'unclosed'
      }
      this.#at = end + 2
    }
    return 'closed'
  }

  /** §4.3.3 consume a numeric token: a number, then a unit or a `%`. */
  #numeric(): Token {
    this.#number()
    if (this.#startsIdentSequence(0)) this.#identSequence()
    else if (this.#text[this.#at] === '%') this.#at++
    return 'other'
  }

  /** §4.3.4 consume an ident-like token: `url(` with no quote after its spaces is a url token, any other name and `(` a function. */
  #identLike(): Token {
    const name = this.#identSequence()
    if (this.#text[this.#at] !== '(') return 'other'
    this.#at++
    if (!/^url$/i.test(name)) return 'function' // ASCII case-insensitive
    while (
      isWhitespace(this.#text[this.#at]) &&
      isWhitespace(this.#text[this.#at + 1])
    )
      this.#at++
    const next = this.#text[this.#at]
    const firstAfterSpaces = isWhitespace(next)
      ? this.#text[this.#at + 1]
      : next
    if (firstAfterSpaces === '"' || firstAfterSpaces === "'") return 'function'
    return this.#url()
  }

  /** §4.3.5 consume a string token: an unescaped newline makes it bad; the end, unclosed. */
  #string(ending: string): Token {
    for (;;) {
      const c = this.#text[this.#at++]
      if (c === undefined) return 'unclosed'
      if (c === ending) return 'other'
      if (c === '\n') {
        this.#at-- // reconsumed: it isn't the string's
        return 'bad-string'
      }
      if (c !== '\\') continue
      const next = this.#text[this.#at]
      if (next === undefined) continue // the end comes next
      if (next === '\n') this.#at++
      else this.#escapedCodePoint()
    }
  }

  /** §4.3.6 consume a url token: a quote, a `(`, a character it can't hold or a space inside make it bad. */
  #url(): Token {
    while (isWhitespace(this.#text[this.#at])) this.#at++
    for (;;) {
      const c = this.#text[this.#at++]
      if (c === undefined) return 'unclosed'
      if (c === ')') return 'other'
      if (isWhitespace(c)) {
        while (isWhitespace(this.#text[this.#at])) this.#at++
        const next = this.#text[this.#at]
        if (next === undefined) return 'unclosed'
        if (next === ')') {
          this.#at++
          return 'other'
        }
        return this.#badUrlRemnants()
      }
      if (c === '"' || c === "'" || c === '(' || isNonPrintable(c))
        return this.#badUrlRemnants()
      if (c === '\\') {
        if (!this.#validEscape(-1)) return this.#badUrlRemnants()
        this.#escapedCodePoint()
      }
    }
  }

  /** §4.3.14 consume the remnants of a bad url: up to the first `)` not escaped, or the end. */
  #badUrlRemnants(): Token {
    for (;;) {
      const c = this.#text[this.#at++]
      if (c === undefined || c === ')') return 'bad-url'
      if (c === '\\' && this.#validEscape(-1)) this.#escapedCodePoint()
    }
  }

  /** §4.3.7 consume an escaped code point, the `\` already consumed: up to six hex digits and one space, or the next code point. */
  #escapedCodePoint(): string {
    const c = this.#text[this.#at]
    if (c === undefined) {
      this.endedInEscape = true
      return '\uFFFD'
    }
    this.#at++
    if (!isHexDigit(c)) return c
    let hex = c
    while (hex.length < 6 && isHexDigit(this.#text[this.#at]))
      hex += this.#text[this.#at++]
    if (isWhitespace(this.#text[this.#at])) this.#at++
    const code = parseInt(hex, 16)
    const replaced =
      code === 0 || (code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff
    return replaced ? '\uFFFD' : String.fromCodePoint(code)
  }

  /** §4.3.8 check if two code points are a valid escape, from `at + offset`: -1 is the spec's current code point, 0 its next. */
  #validEscape(offset: number): boolean {
    return (
      this.#text[this.#at + offset] === '\\' &&
      this.#text[this.#at + offset + 1] !== '\n'
    )
  }

  /** §4.3.9 check if three code points would start an ident sequence, from `at + offset` (as `validEscape`). */
  #startsIdentSequence(offset: number): boolean {
    const first = this.#text[this.#at + offset]
    const second = this.#text[this.#at + offset + 1]
    if (first === '-')
      return (
        isIdentStart(second) || second === '-' || this.#validEscape(offset + 1)
      )
    if (isIdentStart(first)) return true
    return this.#validEscape(offset)
  }

  /** §4.3.10 check if three code points would start a number, from `at + offset` (as `validEscape`). */
  #startsNumber(offset: number): boolean {
    const [first, second, third] = [0, 1, 2].map(
      (i) => this.#text[this.#at + offset + i],
    )
    if (first === '+' || first === '-')
      return isDigit(second) || (second === '.' && isDigit(third))
    if (first === '.') return isDigit(second)
    return isDigit(first)
  }

  /** §4.3.11 consume an ident sequence, escapes read: what it names. */
  #identSequence(): string {
    let name = ''
    for (;;) {
      const c = this.#text[this.#at]
      if (isIdentCodePoint(c)) {
        name += c
        this.#at++
      } else if (this.#validEscape(0)) {
        this.#at++
        name += this.#escapedCodePoint()
      } else return name
    }
  }

  /** §4.3.12 consume a number: a sign, digits, a fraction, an exponent. */
  #number(): void {
    const digits = () => {
      while (isDigit(this.#text[this.#at])) this.#at++
    }
    if (this.#text[this.#at] === '+' || this.#text[this.#at] === '-') this.#at++
    digits()
    if (this.#text[this.#at] === '.' && isDigit(this.#text[this.#at + 1])) {
      this.#at++
      digits()
    }
    const e = this.#text[this.#at]
    const afterE = this.#text[this.#at + 1]
    if (e !== 'e' && e !== 'E') return
    if (isDigit(afterE))
      this.#at++ // the e
    else if (
      (afterE === '+' || afterE === '-') &&
      isDigit(this.#text[this.#at + 2])
    )
      this.#at += 2 // the e and its sign
    else return
    digits()
  }
}

/** §4.2 definitions. */
function isDigit(c: string | undefined): boolean {
  return c !== undefined && c >= '0' && c <= '9'
}

function isHexDigit(c: string | undefined): boolean {
  return c !== undefined && /^[0-9a-fA-F]$/.test(c)
}

/** A letter, `_`, or any code point past ASCII. */
function isIdentStart(c: string | undefined): boolean {
  return c !== undefined && (/^[a-zA-Z_]$/.test(c) || c >= '\u0080')
}

function isIdentCodePoint(c: string | undefined): boolean {
  return isIdentStart(c) || isDigit(c) || c === '-'
}

function isNonPrintable(c: string): boolean {
  return /^[\u0000-\u0008\u000B\u000E-\u001F\u007F]$/.test(c)
}

/** Newline (after §3.3, only LF), tab or space. */
function isWhitespace(c: string | undefined): boolean {
  return c === '\n' || c === '\t' || c === ' '
}
