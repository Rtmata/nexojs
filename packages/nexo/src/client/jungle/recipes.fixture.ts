/** jungle's README recipes, as written there, on a test page: each returns what shows it works. */
import { attach, registry } from '../panel/pieces/core'
import { soundPanel } from '../panel/pieces/sound'
import { animate } from '../theater/pieces/animate'
import {
  cue,
  decibelsToGain,
  noise,
  play,
  rampTo,
  readLevel,
  reverbImpulse,
  toAudioTime,
  trigger,
} from './index'

const life = { signal: new AbortController().signal }
const RATE = 8000
const offline = (seconds = 1, channels = 1) =>
  new OfflineAudioContext(channels, RATE * seconds, RATE)
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const at = (data: Float32Array, seconds: number) =>
  Math.round(data[Math.round(seconds * RATE)]! * 1000) / 1000
function steady(value: number, seconds = 1, rate = RATE) {
  const buffer = new AudioBuffer({ length: rate * seconds, sampleRate: rate })
  buffer.getChannelData(0).fill(value)
  return buffer
}
function sine(context: BaseAudioContext, frequency: number, amplitude = 1) {
  const source = new OscillatorNode(context, { frequency })
  const gain = new GainNode(context, { gain: amplitude })
  source.connect(gain)
  source.start()
  return gain
}
const rms = (data: Float32Array) =>
  Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length)
async function running() {
  const context = new AudioContext()
  await context.resume()
  await wait(100)
  return context
}

;(window as any).recipesTest = {
  async mediaElement() {
    const context = await running()
    const music = new GainNode(context)
    const meter = new AnalyserNode(context)
    music.connect(meter)
    const film = document.querySelector('audio')!
    // the recipe
    new MediaElementAudioSourceNode(context, { mediaElement: film }).connect(
      music,
    )
    await film.play()
    await wait(400)
    const level = readLevel(meter)
    film.pause()
    await context.close()
    return level
  },

  async pageVolume(change: 'volume' | 'mute') {
    const context = offline()
    const master = new GainNode(context)
    master.connect(context.destination)
    const one = new ConstantSourceNode(context)
    one.connect(master)
    one.start()
    const mute = document.querySelector<HTMLInputElement>('#mute')!
    const volume = document.querySelector<HTMLInputElement>('#volume')!
    const stop = new AbortController()
    const { signal } = stop
    // the recipe
    const setMaster = () =>
      rampTo(context, master.gain, mute.checked ? 0 : volume.valueAsNumber, {
        duration: 50,
      })
    volume.addEventListener('input', setMaster, { signal })
    mute.addEventListener('change', setMaster, { signal })
    // the visitor's change, then the sound
    ;(window as any).rendered = new Promise((done) => {
      const render = () => {
        stop.abort()
        context.startRendering().then((b) => done(at(b.getChannelData(0), 0.5)))
      }
      if (change === 'volume')
        volume.addEventListener('input', render, { once: true })
      else mute.addEventListener('change', render, { once: true })
    })
  },

  mediaSession() {
    if (!('mediaSession' in navigator)) return null
    const context = new AudioContext()
    // the recipe
    navigator.mediaSession.metadata = new MediaMetadata({
      title: 'Jungle',
      artist: 'The Witness',
    })
    navigator.mediaSession.setActionHandler('pause', () => context.suspend())
    navigator.mediaSession.setActionHandler('play', () => context.resume())
    const { title, artist } = navigator.mediaSession.metadata
    context.close()
    return [title, artist]
  },

  async ducking() {
    const context = await running()
    const master = new GainNode(context)
    master.connect(context.destination)
    const music = new GainNode(context, { gain: 0.8 }) // the player's music slider
    music.connect(master)
    const voices = new GainNode(context)
    voices.connect(master)
    const narration = steady(1, 0.3, context.sampleRate)
    // the recipe
    const duck = new GainNode(context)
    music.disconnect()
    music.connect(duck).connect(master)
    const line = play(narration, voices)
    rampTo(context, duck.gain, decibelsToGain(-10), { duration: 200 })
    line.ended.then(() => rampTo(context, duck.gain, 1, { duration: 600 }))
    // read it while the voice speaks, and after
    await wait(250)
    const during = [duck.gain.value, music.gain.value]
    await wait(1000)
    const after = [duck.gain.value, music.gain.value]
    await context.close()
    return { during, after, ducked: decibelsToGain(-10) }
  },

  async layers() {
    const context = offline(2)
    const music = new GainNode(context)
    music.connect(context.destination)
    const calmLoop = steady(0.25)
    const tenseLoop = steady(0.5)
    // the recipe, starting at 0.1 s and fading over 1 s from the start
    const start = context.currentTime + 0.1
    const calm = play(calmLoop, music, {
      loop: true,
      when: start,
      signal: life.signal,
    })
    const tense = play(tenseLoop, music, {
      loop: true,
      when: start,
      volume: 0,
      signal: life.signal,
    })
    rampTo(context, calm.volume, 0, { duration: 1000 })
    rampTo(context, tense.volume, 1, { duration: 1000 })
    const data = (await context.startRendering()).getChannelData(0)
    const first = data.findIndex((v) => v !== 0)
    return { first: first / RATE, halfway: at(data, 0.5), end: at(data, 1.5) }
  },

  async limiter() {
    const peaks = async (limited: boolean) => {
      const context = offline(1)
      const master = new GainNode(context)
      sine(context, 200, 4).connect(master) // four times full scale: it would clip
      master.connect(context.destination)
      if (limited) {
        // the recipe
        const limiter = new DynamicsCompressorNode(context, {
          threshold: -3,
          knee: 0,
          ratio: 20,
          attack: 0.003,
          release: 0.25,
        })
        master.disconnect()
        master.connect(limiter).connect(context.destination)
      }
      const data = (await context.startRendering()).getChannelData(0)
      return Math.max(...data.subarray(RATE / 2).map(Math.abs))
    }
    return { open: await peaks(false), limited: await peaks(true) }
  },

  async pan() {
    const sides = async (x: number) => {
      const context = offline(0.5, 2)
      const effects = new GainNode(context)
      effects.connect(context.destination)
      const width = 800
      // the recipe
      const pan = new StereoPannerNode(context)
      pan.connect(effects)
      pan.pan.value = (x - width / 2) / (width / 2)
      play(steady(1), pan)
      const rendered = await context.startRendering()
      return [0, 1].map((c) => at(rendered.getChannelData(c), 0.25))
    }
    return {
      right: await sides(800),
      left: await sides(0),
      middle: await sides(400),
    }
  },

  async filters() {
    const levels = async (filtered: boolean) => {
      const context = offline(1)
      const effects = new GainNode(context)
      effects.connect(context.destination)
      const voiceLine = sine(context, 3000)
      if (filtered) {
        // the recipe, its low-pass
        const muffled = new BiquadFilterNode(context, {
          type: 'lowpass',
          frequency: 400,
        })
        muffled.connect(effects)
        voiceLine.connect(muffled)
      } else voiceLine.connect(effects)
      const data = (await context.startRendering()).getChannelData(0)
      return rms(data.subarray(RATE / 2))
    }
    const echo = async () => {
      const context = offline(1)
      const room = new AudioBuffer({ length: RATE / 2, sampleRate: RATE })
      room.getChannelData(0)[0] = 1 // the sound itself
      room.getChannelData(0)[RATE / 10] = 1 // and an echo 0.1 s later
      const reverb = new ConvolverNode(context, {
        buffer: room,
        disableNormalization: true,
      })
      reverb.connect(context.destination)
      play(steady(1, 0.05), reverb)
      const data = (await context.startRendering()).getChannelData(0)
      return [at(data, 0.02), at(data, 0.12)]
    }
    return {
      open: await levels(false),
      muffled: await levels(true),
      echo: await echo(),
    }
  },

  /** White noise for 200 ms, through the recipe's high-pass or not: how loud its lows (below 1000 Hz) are, at 44.1 kHz so 7000 Hz is inside it. */
  async filteredNoise() {
    const level = async (filtered: boolean) => {
      const context = new OfflineAudioContext(1, 44100 / 4, 44100)
      const effects = new GainNode(context)
      const lows = new BiquadFilterNode(context, { frequency: 1000 }) // the test's ear, not the recipe
      effects.connect(lows).connect(context.destination)
      let into: AudioNode = effects
      if (filtered) {
        // the recipe
        const bright = new BiquadFilterNode(context, {
          type: 'highpass',
          frequency: 7000,
        })
        bright.connect(effects)
        into = bright
      }
      noise(context, into, { color: 'white', duration: 200 })
      return rms((await context.startRendering()).getChannelData(0))
    }
    return { open: await level(false), bright: await level(true) }
  },

  /** A click into the recipe's cave: the dry part at once, the room's tail after it; none with the wet gain at 0. */
  async send() {
    const tailOf = async (wetGain: number) => {
      const context = offline(1)
      const effects = new GainNode(context)
      effects.connect(context.destination)
      // the recipe
      const cave = new GainNode(context)
      const dry = new GainNode(context, { gain: 0.7 })
      const wet = new GainNode(context, { gain: wetGain })
      const room = new ConvolverNode(context, {
        buffer: reverbImpulse(context, { decay: 1800, preDelay: 30 }),
      })
      cave.connect(dry).connect(effects)
      cave.connect(wet).connect(room).connect(effects)
      play(steady(1, 1 / RATE), cave)
      const data = (await context.startRendering()).getChannelData(0)
      return {
        now: at(data, 0),
        tail: rms(data.subarray(RATE * 0.1, RATE * 0.5)),
      }
    }
    return { sent: await tailOf(0.3), dryOnly: await tailOf(0) }
  },

  async theaterMoment() {
    const context = await running()
    const effects = new GainNode(context)
    const meter = new AnalyserNode(context, { fftSize: 256 })
    effects.connect(meter)
    const creak = cue({
      sounds: [steady(1, 0.5, context.sampleRate)],
      destination: effects,
    })
    const door = document.querySelector<HTMLElement>('#door')!
    // the recipe, the door turning for 300 ms
    animate([
      [door, { rotate: ['0deg', '90deg'] }, { duration: 300 }],
      [() => trigger(creak)],
    ])
    await wait(150)
    const early = readLevel(meter)
    await wait(350)
    const late = readLevel(meter)
    await context.close()
    return { early, late }
  },

  /** The recipe's panels, on the page's button; the test clicks it, then `heard` reads the meter. */
  async fromMarkup() {
    const context = await running()
    const ui = new GainNode(context)
    const meter = new AnalyserNode(context, { fftSize: 256 })
    ui.connect(meter)
    ;(window as any).heard = async () => {
      await wait(100)
      const level = readLevel(meter)
      await context.close()
      return level
    }
    const clickSound = steady(1, 0.5, context.sampleRate)
    // the recipe
    const click = cue({ sounds: [clickSound], destination: ui })
    const panels = registry({ sound: soundPanel(trigger, { click }) })
    attach(document.body, panels, life)
    return readLevel(meter) // before the click: silence
  },

  async onTime() {
    const context = await running()
    const effects = new GainNode(context)
    const meter = new AnalyserNode(context, { fftSize: 256 })
    effects.connect(meter)
    const creak = cue({
      sounds: [steady(1, 0.5, context.sampleRate)],
      destination: effects,
    })
    // the recipe: scheduled on the audio clock for 300 ms from now
    trigger(creak, { when: toAudioTime(context, performance.now() + 300) })
    await wait(150)
    const early = readLevel(meter)
    await wait(350)
    const late = readLevel(meter)
    await context.close()
    return { early, late }
  },
}
