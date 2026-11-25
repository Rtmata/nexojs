/** A worker posting sounds by name, as a game's worker would: the page asks for a batch, it answers `done` after it. */
import { postSound } from './index'

self.addEventListener('message', ({ data }) => {
  if (data === 'sounds') {
    postSound(self, 'beep')
    postSound(self, 'beep', { destination: 'music', volume: 0.5 })
    postSound(self, 'hit')
    self.postMessage({ type: 'other' }) // the game's own message: not jungle's
  }
  if (data === 'wrong') {
    postSound(self, 'nope')
    postSound(self, 'hit', { volume: 2 })
    postSound(self, 'beep', { destination: 'nowhere' })
  }
  self.postMessage({ type: 'done' })
})
