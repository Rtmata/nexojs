import { describe, expect, test } from 'bun:test'
import { VersionPicker } from './version-picker'

const picker = new VersionPicker(['en', 'es'])

describe('VersionPicker', () => {
  test('the language asked, else the declared order, else nothing', () => {
    expect(picker.pick({ es: 'Lucha', en: 'Fighter' }, 'es')?.value).toBe(
      'Lucha',
    )
    expect(picker.pick({ en: 'Fighter' }, 'es')).toEqual({
      value: 'Fighter',
      lang: 'en',
      fallback: true,
    })
    expect(picker.pick({ fr: 'Combat' }, 'es')).toBeNull()
  })

  test('only declared languages count: a whole row never answers with its id', () => {
    // 'id' is a language tag too, Indonesian, but not a declared one.
    const row = { 5: 'x', id: 5, en: '', es: null }
    expect(picker.pick(row as Record<string, unknown>, 'es')).toBeNull()
    expect(picker.pick({ id: 5, fr: 'Combat' }, 'id')).toBeNull()
  })

  test('a typed row (an interface) is accepted as it is', () => {
    interface TitleRow {
      en: string
      es: string | null
    }
    const row: TitleRow = { en: 'Fighter', es: null }
    expect(picker.pick(row, 'es')?.value).toBe('Fighter')
  })
})
