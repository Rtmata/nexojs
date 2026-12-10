import { afterEach, expect, test } from 'bun:test'
import { declareEnv } from './env'

const before = { ...process.env }
afterEach(() => {
  for (const name of Object.keys(process.env))
    if (!(name in before)) delete process.env[name]
  delete (globalThis as { __nexoPublicEnv?: unknown }).__nexoPublicEnv
})

test('a declared variable is read when declared; its default stands in when it is unset', () => {
  process.env.MUSEUM_DB = '/srv/museum.db'
  const env = declareEnv({
    MUSEUM_DB: { required: true },
    SITE_NAME: { default: 'Gaming Reservoir' },
    ANALYTICS: {},
  })
  expect(env.MUSEUM_DB).toBe('/srv/museum.db')
  expect(env.SITE_NAME).toBe('Gaming Reservoir')
  expect(env.ANALYTICS).toBeUndefined()
})

test('a required variable that is missing throws when it is declared, saying which', () => {
  delete process.env.MUSEUM_DB
  expect(() => declareEnv({ MUSEUM_DB: { required: true } })).toThrow(
    'windmill: MUSEUM_DB is missing; set it before starting',
  )
})

test('only the variables marked public are what keep puts in the page’s bundle', () => {
  process.env.MUSEUM_DB = '/srv/museum.db'
  process.env.SITE_NAME = 'Reservoir'
  const env = declareEnv({
    MUSEUM_DB: { required: true },
    SITE_NAME: { public: true },
  })
  expect(env.public).toEqual({ SITE_NAME: 'Reservoir' })
})

test('on the page, a public variable reads the value its bundle carries; a private one throws', () => {
  ;(globalThis as { __nexoPublicEnv?: unknown }).__nexoPublicEnv = {
    SITE_NAME: 'Reservoir',
  }
  delete process.env.MUSEUM_DB
  const env = declareEnv({
    MUSEUM_DB: { required: true },
    SITE_NAME: { public: true },
  })
  expect(env.SITE_NAME).toBe('Reservoir')
  expect(() => env.MUSEUM_DB).toThrow(
    'windmill: MUSEUM_DB is server-only; mark it public to use it on the page',
  )
})
