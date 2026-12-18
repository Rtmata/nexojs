/** jungle's pieces on a test page served at http://jungle.localhost: each returns plain values for the test to check. */
import { assets, loadBundle } from '../line/index'
import { cubicOut } from '../theater/pieces/easing'
import {
  audioClock,
  cue,
  loadSound,
  microphone,
  noise,
  placeAt,
  placeListener,
  play,
  playMessages,
  rampTo,
  readLevel,
  readSpectrum,
  resumeOnInput,
  reverbImpulse,
  scheduleAhead,
  toAudioTime,
  toPageTime,
  tone,
  trigger,
} from './index'

const life = { signal: new AbortController().signal }
const RATE = 8000

const offline = (seconds = 1, channels = 1) =>
  new OfflineAudioContext(channels, RATE * seconds, RATE)
const canSuspend = 'suspend' in OfflineAudioContext.prototype

/** A buffer whose every sample is `value`. */
function steady(value: number, seconds = 1) {
  const buffer = new AudioBuffer({ length: RATE * seconds, sampleRate: RATE })
  buffer.getChannelData(0).fill(value)
  return buffer
}
/** A buffer whose sample at each moment is that moment, in seconds: what plays shows where in it it is. */
function ramp(seconds = 1) {
  const buffer = new AudioBuffer({ length: RATE * seconds, sampleRate: RATE })
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = i / RATE
  return buffer
}
const at = (data: Float32Array, seconds: number) =>
  Math.round(data[Math.round(seconds * RATE)]! * 1000) / 1000
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const message = (p: Promise<unknown>) =>
  p.then(
    () => 'no error',
    (e: any) => (e?.name === 'AbortError' ? 'AbortError' : e.message),
  )
const thrown = (run: () => unknown) => {
  try {
    run()
    return 'no error'
  } catch (error) {
    return (error as Error).message
  }
}
async function running() {
  const context = new AudioContext()
  await context.resume()
  await wait(100) // the output has played something: its timestamp means something
  return context
}
/** The loudest sample within 1 ms of `seconds`, to two decimals: a 1000 Hz note's level there. */
function peakAt(data: Float32Array, seconds: number) {
  const i = Math.round(seconds * RATE)
  return (
    Math.round(Math.max(...data.subarray(i - 8, i + 8).map(Math.abs)) * 100) /
    100
  )
}
const rms = (data: Float32Array) =>
  Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length)
/** A ConstantSource at 1 through a gain starting at `start`: the gain is what the output shows. */
function constantThrough(context: BaseAudioContext, start: number) {
  const one = new ConstantSourceNode(context)
  const gain = new GainNode(context, { gain: start })
  one.connect(gain).connect(context.destination)
  one.start()
  return gain
}

;(window as any).jungleTest = {
  canSuspend: () => canSuspend,

  async decodes() {
    const buffer = await loadSound(offline(), '/steady.wav', life)
    const { sampleRate, length, numberOfChannels } = buffer
    return [
      sampleRate,
      length,
      numberOfChannels,
      at(buffer.getChannelData(0), 0.1),
    ]
  },

  async inABundle() {
    const context = offline()
    const cache = assets(life)
    const { a, b } = await loadBundle(
      {
        a: (o) => loadSound(context, '/steady.wav', o),
        b: (o) => loadSound(context, '/steady.wav', o),
      },
      { ...life, cache },
    )
    return a === b
  },

  async failures() {
    const context = offline()
    const undecoded: Error = await loadSound(context, '/noise.ogg', life).catch(
      (error) => error,
    )
    return {
      undecodable: undecoded.message,
      browserSaid: undecoded.cause !== undefined,
      missing: await message(loadSound(context, '/missing.wav', life)),
    }
  },

  async callerGivesUp() {
    const context = offline()
    const cache = { signal: life.signal, entries: new Map() }
    const quitter = new AbortController()
    const first = loadSound(context, '/steady.wav', {
      signal: quitter.signal,
      cache,
    })
    const second = loadSound(context, '/steady.wav', { ...life, cache })
    quitter.abort()
    return [await message(first), (await second).length]
  },

  async failureNotKept() {
    const context = offline()
    const cache = { signal: life.signal, entries: new Map() }
    const once = await message(
      loadSound(context, '/flaky.wav', { ...life, cache }),
    )
    const again = await loadSound(context, '/flaky.wav', { ...life, cache })
    return [once, again.length]
  },

  async playShapes() {
    const context = offline(2)
    play(steady(1), context.destination, {
      volume: 0.5,
      when: 0.25,
      offset: 250,
      duration: 500,
    })
    const data = (await context.startRendering()).getChannelData(0)
    return [0.2, 0.3, 0.7, 0.8].map((s) => at(data, s))
  },

  async playFromOffset() {
    const context = offline(2)
    play(ramp(), context.destination, { offset: 250 })
    const data = (await context.startRendering()).getChannelData(0)
    return [0, 0.5, 0.8].map((s) => at(data, s))
  },

  async rates() {
    const context = offline(1, 2)
    const merger = new ChannelMergerNode(context, { numberOfInputs: 2 })
    merger.connect(context.destination)
    const [fast, detuned] = [0, 1].map((i) => {
      const gain = new GainNode(context)
      gain.connect(merger, 0, i)
      return gain
    })
    play(ramp(), fast!, { playbackRate: 2 })
    play(ramp(), detuned!, { detune: 1200 })
    const rendered = await context.startRendering()
    return [0, 1].map((c) =>
      [0.25, 0.6].map((s) => at(rendered.getChannelData(c), s)),
    )
  },

  async loops() {
    const context = offline(2)
    play(ramp(), context.destination, {
      loop: true,
      loopStart: 250,
      loopEnd: 500,
      signal: life.signal,
    })
    const data = (await context.startRendering()).getChannelData(0)
    const late = Array.from({ length: 80 }, (_, i) => at(data, 1 + i * 0.01))
    return {
      early: at(data, 0.1),
      low: Math.min(...late),
      high: Math.max(...late),
    }
  },

  async stoppedBeforeRendering() {
    const context = offline()
    const stop = new AbortController()
    const voice = play(steady(1), context.destination, {
      loop: true,
      signal: stop.signal,
    })
    stop.abort()
    const data = (await context.startRendering()).getChannelData(0)
    await voice.ended
    return {
      at20ms: at(data, 0.02),
      loudest: Math.max(...data.subarray(RATE * 0.02)),
    }
  },

  async neverSounds() {
    const context = offline()
    const stop = new AbortController()
    stop.abort()
    const voice = play(steady(1), context.destination, {
      when: 0.5,
      signal: stop.signal,
    })
    const data = (await context.startRendering()).getChannelData(0)
    await voice.ended
    return Math.max(...data)
  },

  async stoppedMidway() {
    const context = offline()
    const stop = new AbortController()
    const voice = play(steady(1), context.destination, {
      loop: true,
      signal: stop.signal,
    })
    context.suspend(0.5).then(() => {
      stop.abort()
      context.resume()
    })
    const data = (await context.startRendering()).getChannelData(0)
    await voice.ended
    const index = data.findIndex((v, i) => i > RATE * 0.4 && v < 1)
    const fade = data.subarray(index, index + 0.012 * RATE)
    return {
      before: at(data, 0.45),
      fadeStartsNear: Math.abs(index / RATE - 0.5) < 0.02,
      fadeIsGradual: fade[0]! > 0.8 && fade.some((v) => v > 0.2 && v < 0.8),
      after: at(data, 0.6),
    }
  },

  async eased() {
    const context = offline(1, 2)
    const merger = new ChannelMergerNode(context, { numberOfInputs: 2 })
    merger.connect(context.destination)
    const one = new ConstantSourceNode(context)
    const [linear, cubic] = [0, 1].map((i) => {
      const gain = new GainNode(context, { gain: 0 })
      one.connect(gain).connect(merger, 0, i)
      return gain
    })
    one.start()
    rampTo(context, linear!.gain, 1, { duration: 1000 })
    rampTo(context, cubic!.gain, 1, { duration: 1000, easing: cubicOut })
    const rendered = await context.startRendering()
    const read = (c: number) =>
      [0.25, 0.5, 0.75, 0.99].map((s) => at(rendered.getChannelData(c), s))
    return {
      linear: read(0),
      cubic: read(1),
      expected: [0.25, 0.5, 0.75].map(cubicOut),
    }
  },

  async reaimedMidway() {
    const context = offline(1.5)
    const gain = constantThrough(context, 0)
    rampTo(context, gain.gain, 1, { duration: 1000 })
    context.suspend(0.5).then(() => {
      rampTo(context, gain.gain, 0, { duration: 500 })
      context.resume()
    })
    const data = (await context.startRendering()).getChannelData(0)
    let jump = 0
    for (let i = 1; i < data.length; i++)
      jump = Math.max(jump, Math.abs(data[i]! - data[i - 1]!))
    return { top: Math.max(...data), jump, end: at(data, 1.2) }
  },

  async reaimedLive() {
    const context = await running()
    const gain = constantThrough(context, 0)
    rampTo(context, gain.gain, 1, { duration: 400 })
    await wait(200)
    const middle = gain.gain.value
    rampTo(context, gain.gain, 0, { duration: 200 })
    await wait(50)
    const turning = gain.gain.value
    await wait(350)
    const end = gain.gain.value
    await context.close()
    return { middle, turning, end }
  },

  async heldOnAbort() {
    const context = await running()
    const gain = constantThrough(context, 0)
    const stop = new AbortController()
    rampTo(context, gain.gain, 1, { duration: 400, signal: stop.signal })
    await wait(200)
    stop.abort()
    const held = gain.gain.value
    await wait(400)
    const later = gain.gain.value
    await context.close()
    return { held, later }
  },

  async olderAbortLeavesNewer() {
    const context = await running()
    const gain = constantThrough(context, 0)
    const old = new AbortController()
    rampTo(context, gain.gain, 1, { duration: 400, signal: old.signal })
    rampTo(context, gain.gain, 0.5, { duration: 200 })
    await wait(50)
    old.abort()
    await wait(350)
    const end = gain.gain.value
    await context.close()
    return end
  },

  async atOnce() {
    const context = offline()
    const gain = constantThrough(context, 0)
    rampTo(context, gain.gain, 0.7, { duration: 0 })
    const data = (await context.startRendering()).getChannelData(0)
    return [
      at(data, 0),
      at(data, 0.5),
      thrown(() => rampTo(context, gain.gain, 1, { duration: -1 })),
    ]
  },

  async startsSuspended() {
    const w = window as any
    w.context = new AudioContext()
    resumeOnInput(w.context, life)
    return w.context.state
  },

  stateNow: () => (window as any).context.state,

  async appSuspendKept() {
    const context = await running()
    resumeOnInput(context, life)
    await context.suspend()
    ;(window as any).context = context
    return context.state
  },

  interruptions() {
    const fake = Object.assign(new EventTarget(), {
      state: 'suspended',
      resumes: 0,
      resume() {
        this.resumes++
        return Promise.resolve()
      },
    })
    const stop = new AbortController()
    resumeOnInput(fake as unknown as AudioContext, { signal: stop.signal })
    const counts: number[] = []
    const press = (type: string) => {
      document.dispatchEvent(new Event(type))
      counts.push(fake.resumes)
    }
    const become = (state: string) => {
      fake.state = state
      fake.dispatchEvent(new Event('statechange'))
    }
    press('pointerdown') // 1: suspended at first
    press('keydown') // 2
    press('touchend') // 3
    become('running')
    press('pointerdown') // 3: running, nothing to do
    become('suspended') // the page's own suspend
    press('pointerdown') // 3: left alone
    become('interrupted')
    press('keydown') // 4: interrupted by the system
    become('running')
    become('interrupted')
    stop.abort()
    press('pointerdown') // 4: stopped
    return counts
  },

  /** A context already closed: a press would only make it reject. */
  closedLeftAlone() {
    const fake = Object.assign(new EventTarget(), {
      state: 'closed',
      resumes: 0,
      resume() {
        this.resumes++
        return Promise.reject(new DOMException('closed', 'InvalidStateError'))
      },
    })
    resumeOnInput(fake as unknown as AudioContext, life)
    document.dispatchEvent(new Event('pointerdown'))
    return fake.resumes
  },

  picks() {
    const context = offline()
    const takes = [steady(1), steady(1), steady(1)]
    const footsteps = cue({ sounds: takes, destination: context.destination })
    const order = Array.from({ length: 300 }, () =>
      takes.indexOf(trigger(footsteps).source.buffer!),
    )
    const lone = cue({ sounds: [takes[0]!], destination: context.destination })
    const loneOrder = [1, 2, 3].map(
      () => trigger(lone).source.buffer === takes[0],
    )
    return {
      repeats: order.filter((take, i) => i > 0 && take === order[i - 1]).length,
      used: [0, 1, 2].map((take) => order.filter((t) => t === take).length),
      loneOrder,
    }
  },

  ranges() {
    const context = offline()
    const varied = cue({
      sounds: [steady(1)],
      destination: context.destination,
      volume: [0.5, 1],
      playbackRate: [0.9, 1.1],
    })
    const voices = Array.from({ length: 300 }, () => trigger(varied))
    const volumes = voices.map((v) => v.volume.value)
    const rates = voices.map((v) => v.source.playbackRate.value)
    const fixed = trigger(
      cue({
        sounds: [steady(1)],
        destination: context.destination,
        volume: 0.3,
        playbackRate: 2,
      }),
    )
    return {
      volumes: [Math.min(...volumes), Math.max(...volumes)],
      rates: [Math.min(...rates), Math.max(...rates)],
      fixed: [fixed.volume.value, fixed.source.playbackRate.value],
    }
  },

  async region() {
    const context = offline()
    const sprite = cue({
      sounds: [{ buffer: ramp(), offset: 250, duration: 250 }],
      destination: context.destination,
    })
    trigger(sprite, { when: 0.1 })
    const data = (await context.startRendering()).getChannelData(0)
    return [0.05, 0.2, 0.3, 0.4].map((s) => at(data, s))
  },

  async voiceLimit() {
    const context = offline()
    const limited = cue({
      sounds: [steady(1, 2)],
      destination: context.destination,
      voices: 2,
    })
    for (let i = 0; i < 3; i++) trigger(limited)
    const sounding = limited.sounding.length
    const data = (await context.startRendering()).getChannelData(0)
    return { sounding, at500: at(data, 0.5), at1ms: at(data, 0.001) }
  },

  /** One voice, two hits placed ahead at 40 and 80 ms: the first sounds until the second starts. */
  async voiceLimitAhead() {
    const context = offline()
    const hat = cue({
      sounds: [steady(1)],
      destination: context.destination,
      voices: 1,
    })
    trigger(hat, { when: 0.04 })
    trigger(hat, { when: 0.08 })
    trigger(hat, { when: 0.12 })
    const data = (await context.startRendering()).getChannelData(0)
    return [0.03, 0.06, 0.1, 0.14].map((s) => at(data, s))
  },

  /** One voice: a take stopped, then another placed ahead at 80 ms: the stopped one stays silent. */
  async voiceLimitStoppedAhead() {
    const context = offline()
    const hat = cue({
      sounds: [steady(1)],
      destination: context.destination,
      voices: 1,
    })
    trigger(hat)
    for (const take of hat.sounding) take.stop.abort()
    trigger(hat, { when: 0.08 })
    const data = (await context.startRendering()).getChannelData(0)
    return [0.04, 0.0805].map((s) => at(data, s))
  },

  /** One voice: a take sounding, another placed ahead at 100 ms, then every take in `sounding` stopped. */
  async voiceLimitStopAll() {
    const context = offline()
    const ambience = cue({
      sounds: [steady(1)],
      destination: context.destination,
      voices: 1,
    })
    trigger(ambience)
    trigger(ambience, { when: 0.1 })
    const sounding = ambience.sounding.length
    for (const take of ambience.sounding) take.stop.abort()
    const data = (await context.startRendering()).getChannelData(0)
    return { sounding, at50ms: at(data, 0.05) }
  },

  async timeMatch(skipNow: boolean) {
    const context = await running()
    const page = performance.now() + 500
    const clock = audioClock(context)
    const roundTrip = clock.toPageTime(clock.toAudioTime(page)) - page
    const atReading =
      clock.toAudioTime(clock.performanceTime) === clock.contextTime
    const shorthandsTrip =
      toPageTime(context, toAudioTime(context, page)) - page
    const nowAhead = skipNow
      ? null
      : toAudioTime(context, performance.now()) - context.currentTime
    await context.suspend()
    const stillAhead =
      toAudioTime(context, performance.now() + 500) - context.currentTime
    await context.close()
    return { roundTrip, atReading, shorthandsTrip, nowAhead, stillAhead }
  },

  async placed() {
    const context = offline(0.5, 2)
    const panner = new PannerNode(context, {
      panningModel: 'equalpower',
      positionX: -1,
      positionZ: -1,
    })
    panner.connect(context.destination)
    const one = new ConstantSourceNode(context)
    one.connect(panner)
    one.start()
    placeAt(panner, [1, 0, -1], { duration: 100 })
    const rendered = await context.startRendering()
    const [left, right] = [0, 1].map((c) => rendered.getChannelData(c))
    return [0.005, 0.05, 0.2].map((s) => at(left!, s) - at(right!, s))
  },

  async listenerPlaced() {
    const sides = async (place: Parameters<typeof placeListener>[1]) => {
      const context = offline(0.5, 2)
      const panner = new PannerNode(context, {
        panningModel: 'equalpower',
        positionZ: -1,
      })
      panner.connect(context.destination)
      const one = new ConstantSourceNode(context)
      one.connect(panner)
      one.start()
      placeListener(context, place)
      const rendered = await context.startRendering()
      const [left, right] = [0, 1].map((c) => rendered.getChannelData(c))
      return at(left!, 0.4) - at(right!, 0.4)
    }
    return {
      turned: await sides({ position: [0, 0, 0], forward: [1, 0, 0] }),
      moved: await sides({ position: [-1, 0, -1] }),
    }
  },

  async levels() {
    const context = await running()
    const sine = new OscillatorNode(context, { frequency: 1000 })
    const analyser = new AnalyserNode(context, { fftSize: 2048 })
    sine.connect(analyser)
    sine.start()
    await wait(300)
    const bands = new Float32Array(analyser.frequencyBinCount)
    const same = readSpectrum(analyser, bands) === bands
    const loudest = bands.indexOf(Math.max(...bands))
    const result = {
      level: readLevel(analyser),
      levelInto: readLevel(analyser, new Float32Array(analyser.fftSize)),
      wrongLevel: thrown(() => readLevel(analyser, new Float32Array(3))),
      same,
      loudest,
      expected: Math.round(1000 / (context.sampleRate / analyser.fftSize)),
      inRange: bands.every((v) => v >= 0 && v <= 1),
      fresh: readSpectrum(analyser).length === analyser.frequencyBinCount,
      wrong: thrown(() => readSpectrum(analyser, new Float32Array(3))),
    }
    await context.close()
    return result
  },

  async microphoneOpens() {
    const context = new AudioContext()
    const stop = new AbortController()
    const node = await microphone(context, { signal: stop.signal })
    const track = node.mediaStream.getAudioTracks()[0]!
    const before = [
      node instanceof MediaStreamAudioSourceNode,
      track.readyState,
    ]
    stop.abort()
    const none = await message(
      microphone(context, {
        ...life,
        constraints: { deviceId: { exact: 'none' } },
      }),
    )
    await context.close()
    return { before, after: track.readyState, none }
  },

  /** An already aborted signal: is the visitor asked at all? */
  async microphoneGivenUp() {
    const context = new AudioContext()
    const platform = navigator.mediaDevices.getUserMedia
    let asked = 0
    navigator.mediaDevices.getUserMedia = (constraints) => {
      asked++
      return platform.call(navigator.mediaDevices, constraints)
    }
    const stop = new AbortController()
    stop.abort()
    const said = await message(microphone(context, { signal: stop.signal }))
    navigator.mediaDevices.getUserMedia = platform
    await context.close()
    return { asked, said }
  },

  /** The microphone opened, but its node can't be made (as Firefox's at another sample rate): its tracks. */
  async microphoneNodeFails() {
    const context = new AudioContext()
    const platform = navigator.mediaDevices.getUserMedia
    let stream: MediaStream | undefined
    navigator.mediaDevices.getUserMedia = async (constraints) =>
      (stream = await platform.call(navigator.mediaDevices, constraints))
    const Node = window.MediaStreamAudioSourceNode
    window.MediaStreamAudioSourceNode = class {
      constructor() {
        throw new DOMException('another sample rate', 'NotSupportedError')
      }
    } as unknown as typeof MediaStreamAudioSourceNode
    const failed: Error = await microphone(context, life).catch((e) => e)
    window.MediaStreamAudioSourceNode = Node
    navigator.mediaDevices.getUserMedia = platform
    await context.close()
    return {
      said: failed.message,
      platformSaid: (failed.cause as Error | undefined)?.name,
      tracks: stream!.getTracks().map((track) => track.readyState),
    }
  },

  /** A note of 400 ms, with a signal never aborted or none: its peaks at `times` (0.05 … 0.6 s by default). */
  async toneShape(
    options: { signal?: boolean; decay?: number; times?: number[] } = {},
  ) {
    const context = offline()
    const stop = new AbortController()
    const voice = tone(context, context.destination, {
      frequency: 1000,
      type: 'sine',
      duration: 400,
      volume: 0.8,
      envelope: {
        attack: 100,
        decay: options.decay ?? 100,
        sustain: 0.5,
        release: 100,
      },
      ...(options.signal && { signal: stop.signal }),
    })
    const data = (await context.startRendering()).getChannelData(0)
    await voice.ended
    const times = options.times ?? [0.05, 0.1, 0.15, 0.3, 0.45, 0.6]
    return times.map((s) => peakAt(data, s))
  },

  /**
   * A note held (no duration) or released early (a duration with a
   * signal), its signal aborted at `abortAt` seconds while the offline
   * context renders: its peaks at `times`.
   */
  async toneReleased(options: {
    abortAt: number
    duration?: number
    attack: number
    times: number[]
  }) {
    const context = offline()
    const stop = new AbortController()
    const envelope = {
      attack: options.attack,
      decay: 0,
      sustain: 1,
      release: 100,
    }
    const voice = tone(context, context.destination, {
      frequency: 1000,
      type: 'sine',
      volume: 0.8,
      envelope,
      signal: stop.signal,
      ...(options.duration !== undefined && { duration: options.duration }),
    } as Parameters<typeof tone>[2])
    context.suspend(options.abortAt).then(() => {
      stop.abort()
      context.resume()
    })
    const data = (await context.startRendering()).getChannelData(0)
    await voice.ended
    return options.times.map((s) => peakAt(data, s))
  },

  /** A note, held and with a duration, whose signal aborted before its `when`: it never sounds, and it ends. */
  async abortedNeverSounds() {
    const loudest = async (duration?: number) => {
      const context = offline()
      const stop = new AbortController()
      stop.abort()
      const voice = tone(context, context.destination, {
        frequency: 1000,
        type: 'sine',
        when: 0.2,
        signal: stop.signal,
        ...(duration !== undefined && { duration }),
      })
      const data = (await context.startRendering()).getChannelData(0)
      await voice.ended
      return Math.max(...data.map(Math.abs))
    }
    return [await loudest(), await loudest(300)]
  },

  /** Two white noises at once into two channels, then silence; the buffers kept per colour and context. */
  async noiseShape() {
    const context = offline(1, 2)
    const merger = new ChannelMergerNode(context, { numberOfInputs: 2 })
    merger.connect(context.destination)
    const [left, right] = [0, 1].map((i) => {
      const gain = new GainNode(context)
      gain.connect(merger, 0, i)
      return gain
    })
    const options = { color: 'white', duration: 400, volume: 0.8 } as const
    const first = noise(context, left!, options)
    const second = noise(context, right!, options)
    const pink = noise(context, right!, { ...options, color: 'pink' })
    const other = offline()
    const elsewhere = noise(other, other.destination, options)
    const rendered = await context.startRendering()
    await Promise.all([first.ended, second.ended, pink.ended])
    const [a, b] = [0, 1].map((c) => rendered.getChannelData(c))
    const during = (data: Float32Array) =>
      data.subarray(RATE * 0.05, RATE * 0.35)
    return {
      loud: rms(during(a!)) > 0.2,
      bounded: Math.max(...a!.map(Math.abs)) <= 0.8 + 1e-6,
      different: during(a!).some((v, i) => v !== during(b!)[i]),
      after: Math.max(...a!.subarray(RATE * 0.45).map(Math.abs)),
      sameBuffer: first.source.buffer === second.source.buffer,
      otherColour: first.source.buffer !== pink.source.buffer,
      otherContext: first.source.buffer !== elsewhere.source.buffer,
      looped: first.source.loop,
    }
  },

  /** Held pink noise, released at 0.5 s with a 50 ms release: sounding before, silent after. */
  async noiseHeld() {
    const context = offline()
    const stop = new AbortController()
    const voice = noise(context, context.destination, {
      color: 'pink',
      envelope: { attack: 5, decay: 0, sustain: 1, release: 50 },
      signal: stop.signal,
    })
    context.suspend(0.5).then(() => {
      stop.abort()
      context.resume()
    })
    const data = (await context.startRendering()).getChannelData(0)
    await voice.ended
    return {
      before: rms(data.subarray(RATE * 0.1, RATE * 0.45)) > 0.05,
      after: Math.max(...data.subarray(RATE * 0.58).map(Math.abs)),
    }
  },

  /** An impulse of 500 ms after 50 ms of silence, read; then a click through a ConvolverNode made with it. */
  async impulse() {
    const context = offline()
    const room = reverbImpulse(context, { decay: 500, preDelay: 50 })
    const [left, right] = [0, 1].map((c) => room.getChannelData(c))
    const window = (data: Float32Array, from: number, to: number) =>
      rms(data.subarray(Math.round(RATE * from), Math.round(RATE * to)))
    const read = {
      shape: [room.numberOfChannels, room.length, room.sampleRate],
      silentFirst: [left!, right!].every((data) =>
        data.subarray(0, RATE * 0.05).every((v) => v === 0),
      ),
      soundsAfter: left![RATE * 0.05 + 1] !== 0 || left![RATE * 0.05 + 2] !== 0,
      independent: left!.some((v, i) => v !== right![i]),
      fallsAbout60dB:
        20 * Math.log10(window(left!, 0.5, 0.55) / window(left!, 0.05, 0.1)),
    } // read before the convolver takes it: Firefox detaches its arrays then
    const convolver = new ConvolverNode(context, { buffer: room })
    convolver.connect(context.destination)
    play(steady(1, 1 / RATE), convolver)
    const tail = (await context.startRendering()).getChannelData(0)
    return { ...read, echoes: window(tail, 0.1, 0.2) > 0 }
  },

  /**
   * scheduleAhead on a running context: every window it gives, with the
   * clock when it was given; the main thread blocked for 250 ms midway;
   * then aborted. The Worker it makes, counted.
   */
  async windows() {
    const context = await running()
    const made: Worker[] = []
    let terminated = 0
    const Platform = window.Worker
    window.Worker = class extends Platform {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args)
        made.push(this)
      }
      override terminate() {
        terminated++
        super.terminate()
      }
    }
    const given: { from: number; to: number; now: number }[] = []
    const stop = new AbortController()
    const startedAt = context.currentTime
    scheduleAhead(
      context,
      ({ from, to }) => given.push({ from, to, now: context.currentTime }),
      { lookahead: 100, signal: stop.signal },
    )
    const aborted = new AbortController()
    aborted.abort()
    let calledAborted = 0
    scheduleAhead(context, () => calledAborted++, { signal: aborted.signal })
    const ownWindow = new AbortController() // a piece that ends within its first window
    scheduleAhead(context, () => ownWindow.abort(), {
      signal: ownWindow.signal,
    })
    window.Worker = Platform
    const enough = performance.now() + 2000 // the timer is loose, the more so on a busy machine
    while (given.length < 4 && performance.now() < enough) await wait(10)
    const beforeBlock = given.length
    const until = performance.now() + 250
    while (performance.now() < until); // jank: the main thread busy
    await wait(200)
    stop.abort()
    const whenStopped = given.length
    await wait(200)
    // the clock may move on between two reads in a task, by as much as a buffer of the output
    const margin = context.baseLatency + 0.01
    await context.close()
    return {
      startsNow: Math.abs(given[0]!.from - startedAt) < margin,
      contiguous: given.every((w, i) => i === 0 || w.from === given[i - 1]!.to),
      ahead: given.every((w) => w.to - w.now >= 0.1 - margin),
      notFurther: given.every((w) => w.to - w.now <= 0.1 + 0.03),
      lateCovered: given.slice(beforeBlock).some((w) => w.from < w.now),
      wakes: beforeBlock,
      afterAbort: given.length - whenStopped,
      workersMade: made.length,
      workersTerminated: terminated,
      calledAborted,
    }
  },

  /** How long after scheduleAhead its worker's timer first wakes, with a lookahead of a second, in ms. */
  async firstWake() {
    const context = await running()
    const wakes: number[] = []
    const Platform = window.Worker
    window.Worker = class extends Platform {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args)
        this.addEventListener('message', () => wakes.push(performance.now()))
      }
    }
    const stop = new AbortController()
    const called = performance.now()
    scheduleAhead(context, () => {}, { lookahead: 1000, signal: stop.signal })
    window.Worker = Platform
    const enough = called + 2000
    while (wakes.length === 0 && performance.now() < enough) await wait(10)
    stop.abort()
    await context.close()
    return wakes[0]! - called
  },

  /** scheduleAhead on a page whose CSP refuses a worker from a blob: what it says, thrown or reported. */
  async refusedWorker() {
    const context = await running()
    const said: { message: string; withCause: boolean }[] = []
    const hear = (error: Error) =>
      said.push({
        message: error.message,
        withCause: error.cause !== undefined,
      })
    const original = window.reportError
    window.reportError = (error) => hear(error as Error)
    try {
      scheduleAhead(context, () => {}, { signal: new AbortController().signal })
    } catch (error) {
      hear(error as Error)
    }
    await wait(300)
    window.reportError = original
    await context.close()
    return said
  },

  async worker(code: string) {
    const context = offline(1, 3)
    const merger = new ChannelMergerNode(context, { numberOfInputs: 3 })
    merger.connect(context.destination)
    const [main, music, cues] = [0, 1, 2].map((i) => {
      const gain = new GainNode(context)
      gain.connect(merger, 0, i)
      return gain
    })
    const hit = cue({ sounds: [steady(1)], destination: cues! })
    const worker = new Worker(
      URL.createObjectURL(new Blob([code], { type: 'text/javascript' })),
    )
    const stop = new AbortController()
    playMessages(worker, {
      sounds: { beep: steady(1), hit },
      destinations: { default: main!, music: music! },
      signal: stop.signal,
    })
    const errors: string[] = []
    window.addEventListener('error', (e) => {
      errors.push(e.message)
      e.preventDefault()
    })
    const batch = (name: string) =>
      new Promise<void>((done) => {
        worker.addEventListener(
          'message',
          ({ data }) => data?.type === 'done' && done(),
        )
        worker.postMessage(name)
      })
    await batch('sounds')
    await batch('wrong')
    stop.abort()
    await batch('sounds') // no longer heard
    worker.terminate()
    const rendered = await context.startRendering()
    return {
      channels: [0, 1, 2].map((c) => at(rendered.getChannelData(c), 0.5)),
      errors,
    }
  },
}
