import { describe, expect, test } from 'bun:test'
import { fromHash } from './sources'

describe('hashUrl reads its route', () => {
  test("on a scheme with no origin (tauri://), keeping the page's scheme and host", () => {
    expect(fromHash('tauri://localhost/#/book/3?p=2#notes').href).toBe(
      'tauri://localhost/book/3?p=2#notes',
    )
  })
})
