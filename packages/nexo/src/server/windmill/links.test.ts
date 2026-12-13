import { describe, expect, test } from 'bun:test'
import { linksIn } from './links'

describe('linksIn', () => {
  test('a data: URL in a srcset is one link, its comma kept', () => {
    expect(
      linksIn('<img srcset="data:image/png;base64,AAAA 1x, /b.png 2x">'),
    ).toEqual(['data:image/png;base64,AAAA', '/b.png'])
  })

  test('a numeric reference past the last code point stays as written', () => {
    expect(
      linksIn('<a href="/a&#x110000;"></a><img src="&#99999999;">'),
    ).toEqual(['/a&#x110000;', '&#99999999;'])
  })
})
