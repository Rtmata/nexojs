import { expect, test } from 'bun:test'
import { oldFilm } from './old-film'

test("pixi-filters' defaults (OldFilmFilter.DEFAULT_OPTIONS)", () => {
  expect(oldFilm()).toMatchObject({
    sepia: 0.3,
    noise: 0.3,
    noiseSize: 1,
    scratch: 0.5,
    scratchDensity: 0.3,
    scratchWidth: 1,
    vignetting: 0.3,
    vignettingAlpha: 1,
    vignettingBlur: 0.3,
    seed: 0,
  })
})

test("the filter's own settings are kept apart from the film's", () => {
  const film = oldFilm({ seed: 0.4, enabled: false })
  expect(film).toMatchObject({ seed: 0.4, enabled: false })
  expect(film.uniforms).toEqual({})
})

test('the fields are packed into the uniforms of the next make; no padding', () => {
  const film = oldFilm()
  Object.assign(film, { sepia: 0.8, noise: 0.1, noiseSize: 2, scratch: -0.5 })
  Object.assign(film, { scratchDensity: 0.6, scratchWidth: 3, seed: 0.2 })
  Object.assign(film, { vignetting: 0.4, vignettingAlpha: 0.5 })
  Object.assign(film, { vignettingBlur: 0.6 })
  expect(film.make(film)).toMatchObject({
    passes: [
      {
        uniforms: {
          uSepia: 0.8,
          uNoise: [0.1, 2],
          uScratch: [-0.5, 0.6, 3],
          uVignetting: [0.4, 0.5, 0.6],
          uSeed: 0.2,
        },
      },
    ],
    padding: 0,
  })
})
