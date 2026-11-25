# jungle

Sound for Nexo, on the platform's own Web Audio graph: a bus is a `GainNode`, a page `<audio>` joins as a `MediaElementAudioSourceNode`, an effect is the platform's node for it. jungle adds pieces only for what the platform lacks: loading with a cache, playing a buffer as a voice you can fade and stop, eased ramps that can turn midway, resuming after the first gesture, sound events with takes and limits, clocks, space, meters, the microphone, notes, and sounds asked for by a worker. The name is from The Witness: the jungle's panels are solved by listening.

## At a glance

```ts
import {
  cue,
  loadSound,
  play,
  rampTo,
  resumeOnInput,
  trigger,
} from '@nexoamigos/nexo/jungle'
import { assets, loadBundle } from '@nexoamigos/nexo/line'

const controller = new AbortController()
const { signal } = controller

// The graph: the context, a master bus, a bus per kind of sound
const context = new AudioContext()
const master = new GainNode(context)
master.connect(context.destination)
const music = new GainNode(context, { gain: 0.5 })
music.connect(master)
const effects = new GainNode(context)
effects.connect(master)

// Browsers keep the context suspended until the first press, key or tap
resumeOnInput(context, { signal })

// Loaded once into the cache, decoded at the context's rate
const { bgm, step1, step2, step3 } = await loadBundle(
  {
    bgm: (o) => loadSound(context, '/audio/bgm.ogg', o),
    step1: (o) => loadSound(context, '/audio/step1.ogg', o),
    step2: (o) => loadSound(context, '/audio/step2.ogg', o),
    step3: (o) => loadSound(context, '/audio/step3.ogg', o),
  },
  { signal, cache: assets({ signal }) },
)

// Music, looped until the signal aborts, fading in over a second
const song = play(bgm, music, { loop: true, volume: 0, signal })
rampTo(context, song.volume, 1, { duration: 1000 })

// A footstep: one of three takes, a little different each time, four at most at once
const footstep = cue({
  sounds: [step1, step2, step3],
  destination: effects,
  volume: [0.8, 1],
  playbackRate: [0.95, 1.05],
  voices: 4,
})
trigger(footstep)

// Leaving: the loop fades out and stops, the listeners go, the cache forgets
controller.abort()
```

## Setup

Every piece has its own import path: `@nexoamigos/nexo/jungle/load-sound`, `jungle/play`, `jungle/ramp-to`, `jungle/resume-on-input`, `jungle/cue`, `jungle/decibels`, `jungle/audio-time`, `jungle/next-beat`, `jungle/place`, `jungle/read-level`, `jungle/read-spectrum`, `jungle/microphone`, `jungle/tone`, `jungle/play-messages` (`postSound` and `playMessages`). The index `@nexoamigos/nexo/jungle` lists them all. Nothing runs at import.

jungle imports no other module. line's cache fits `loadSound` because jungle declares the shape it uses (`SoundCache`: a `signal` and its `entries`); theater's easings fit `rampTo` because an easing is a function `t → t`.

Everything runs on the page, except `postSound`: no engine gives a worker Web Audio, so a worker posts sounds by name and the page plays them.

## The graph

1. `new AudioContext()`: one per page, its clock is `context.currentTime`, in seconds.
2. A master `GainNode` connected to `context.destination`: the page's one volume.
3. A bus per kind of sound (music, effects, voices, interface), each a `GainNode` connected to master: what a player's sliders move.
4. Sounds connect to a bus, never straight to the destination: `play(jump, effects)`.

Good practice, briefly:

- **Mix in decibels.** Ears hear ratios: a step of -6 dB (half the gain) sounds the same at any level. `decibelsToGain(-12)` for a bus, `gainToDecibels(master.gain.value)` to show one.
- **Leave headroom.** Many sounds at once add up past 0 dB and clip. Keep buses below 1 (music around -6 dB to -12 dB) and put a limiter last (see recipes).
- **One bus per thing a player can change,** and a separate one for what the game changes on its own (ducking), so neither overwrites the other.

## loadSound

`loadSound(context, url, { signal, cache?, priority? })` fetches one file and decodes it at `context`'s sample rate into an `AudioBuffer`, in any format this browser decodes. One it can't is an error that says so: `jungle: /audio/bgm.caf can't be decoded here (EncodingError); this browser may not play this format: offer another`.

- `cache` is line's `assets({ signal })` (or any value with its `signal` and `entries`): the same URL at the same rate is fetched and decoded once, and the loading lives by the cache's signal. A caller's own `signal` only stops its waiting. A loading that fails isn't kept, so the next one fetches again.
- `priority` is `fetch`'s own: `'low'` for what loads in the background.
- It works inside line's `loadBundle`: `{ bgm: (o) => loadSound(context, url, o) }`.

## play and Voice

`play(buffer, destination, options?)` plays a buffer through a `GainNode` of its own and gives a `Voice`: `{ source, volume, ended }` — the `AudioBufferSourceNode`, its gain's `AudioParam` (fade it with `rampTo`), and a promise that resolves when it ends. When it ends, its nodes leave the graph.

| Option                 | Default         | What it does                                                                                 |
| ---------------------- | --------------- | -------------------------------------------------------------------------------------------- |
| `volume`               | 1               | The voice's gain.                                                                            |
| `playbackRate`         | 1               | 2 plays an octave up in half the time.                                                       |
| `detune`               | 0               | In cents: 1200 is an octave up.                                                              |
| `offset`               | 0               | Where in the sound to start, in ms.                                                          |
| `duration`             | to the end      | How long to play, in ms.                                                                     |
| `when`                 | now             | When to start, on the context's clock in **seconds** (see below).                            |
| `loop`                 | `false`         | `true` loops; it then needs `signal`, as nothing else would ever stop it (the type says so). |
| `loopStart`, `loopEnd` | the whole sound | In ms, with `loop` only.                                                                     |
| `signal`               |                 | Stops the voice with a 10 ms fade, so it doesn't click. Required with `loop`.                |

**`when` keeps the platform's unit.** Every length of time in Nexo is in ms, `offset` and `duration` here too. `when` is not a length but a moment on the audio clock, `context.currentTime`, which the platform counts in seconds: a `when` from `context.currentTime + 0.5`, `nextBeat` or `toAudioTime` goes in as it is, with no conversion to forget.

## rampTo

`rampTo(context, param, value, { duration, easing?, signal? })` moves any `AudioParam` from where it is now to `value` over `duration` ms, along `easing` (linear when left out; theater's `cubicOut` and the rest fit as they are). Called again before it ends, it turns from wherever it has got to, with no jump. `duration: 0` sets the value at once. Aborting `signal` holds the value where it is; a newer ramp on the same param isn't stopped by an older one's signal.

It takes the context because a param doesn't know its clock, and the ramps are scheduled at exact audio times. They are straight ramps between stops 10 ms apart, not one value curve: Firefox can't cancel a value curve under way, so a fade couldn't be turned.

## resumeOnInput

`resumeOnInput(context, { signal })` resumes a context the browser suspended (autoplay rules) on the first `pointerdown`, `keydown` or `touchend` on the page, and again after the system interrupts it (a phone call: the `interrupted` state). A `suspend()` your page asks for once the context has run is left alone: a press doesn't undo it.

## cue and trigger

A cue is a sound event as FMOD and Wwise have one, as a plain value: `cue({ sounds, destination, volume?, playbackRate?, voices? })`.

- `sounds`: the takes, whole `AudioBuffer`s or regions of one, `{ buffer, offset, duration }` in ms (a sprite: many sounds in one file).
- Each `trigger(cue, { when? })` picks a take at random, never the one just played, with a `volume` and a `playbackRate` picked inside `[low, high]` (or fixed numbers), and gives its `Voice`.
- `voices` caps how many takes sound at once: one more fades out the oldest (10 ms).
- `cue.sounding` lists what is sounding, oldest first.

## Decibels

`gainToDecibels(gain)` and `decibelsToGain(decibels)`: 1 is 0 dB, 0.5 about -6 dB, 0 is `-Infinity`.

## Timing: toAudioTime, toPageTime, nextBeat

- `toAudioTime(context, pageTime)`: a page time (`performance.now()`, an event's `timeStamp`, a frame's time, in ms) as the audio time at which the speakers play it, the `when` that sounds at that moment. It uses the platform's `getOutputTimestamp`, which counts the output's latency. On a context that isn't running the clock stands still, so the match is where it stands.
- `toPageTime(context, audioTime)`: the other way, to show something when it is heard.
- `nextBeat(time, { bpm, start?, division? })`: the next beat at or after `time` on a tempo's grid (audio clock seconds, as `when`); `division: 2` for eighth notes in 4/4. Before `start`, the first beat is `start`.

## Space: placeAt and placeListener

- `placeAt(panner, [x, y, z], { duration? })` moves a `PannerNode` there, gliding over `duration` ms (20 by default) so a move each frame doesn't crackle.
- `placeListener(context, { position, forward?, up?, duration? })` moves `context.listener`, and turns it when `forward` or `up` is given. Firefox gives the listener no params to glide (no `positionX`): there it moves at once.

Web Audio's axes: x right, y up, z towards the listener's back; a listener faces `[0, 0, -1]` at first.

## Meters: readLevel and readSpectrum

- `readLevel(analyser)`: how loud the analyser's input is now, 0 to 1 (the root mean square of its last `fftSize` samples; a full-scale sine reads about 0.71).
- `readSpectrum(analyser, into?)`: each band's loudness, low to high, 0 to 1 between the analyser's `minDecibels` and `maxDecibels`, into `into` when given so a frame needn't make an array.

## microphone

`microphone(context, { signal, constraints? })` asks for the microphone and gives it as a `MediaStreamAudioSourceNode`. When `signal` aborts, the tracks stop (the browser's recording mark goes away) and the node leaves the graph. Not allowed, or no microphone, rejects with `jungle: no microphone could be opened (NotAllowedError): …`, the platform's error as `cause`. It needs a secure page (https or localhost).

## tone

`tone(context, destination, { frequency, type, duration, envelope?, volume?, when? })` plays a synthesized note: an oscillator through an envelope `{ attack, decay, sustain, release }` (ms, and `sustain` 0 to 1), held for `duration` ms with its release after. It gives a `Voice` whose `source` is the `OscillatorNode`. Without an envelope: 5 ms up, held, 20 ms down, so it doesn't click.

## In a worker

A worker has no Web Audio in any engine, so it asks the page by name:

```ts
// worker
postSound(self, 'jump')
postSound(self, 'coin', { destination: 'interface', volume: 0.5 })

// page
playMessages(worker, {
  sounds: { jump, coin, footstep }, // buffers and cues
  destinations: { default: effects, interface: ui },
  signal,
})
```

The message is `{ type: 'jungle:play', name, options }`; your own `onmessage` sees it too, so skip the `jungle:` ones. A buffer's name plays to the destination its message names, or `destinations.default`; a cue's name triggers it as it was set up, with no options. No loops (nothing could stop them from a message) and no `when` (the worker has no audio clock). A name or a destination the page doesn't have is an error on the page.

## Recipes

The platform does these with no piece of jungle's, or with one call; each has a browser test.

### A page `<audio>` or `<video>` into a bus

```ts
const film = document.querySelector('video')!
new MediaElementAudioSourceNode(context, { mediaElement: film }).connect(music)
```

The element keeps its own controls, streaming and seeking; its sound now goes through the bus, the master volume and any effect.

### A page volume and mute (WCAG 1.4.2)

Audio that plays on its own for more than 3 seconds needs a way to pause or stop it, or a volume of its own, apart from the system's (WCAG 1.4.2, Audio Control). Real controls on the page, which keyboards and screen readers reach:

```html
<label><input type="checkbox" id="mute" /> Mute</label>
<label
  >Volume <input type="range" id="volume" min="0" max="1" step="0.01" value="1"
/></label>
```

```ts
const setMaster = () =>
  rampTo(context, master.gain, mute.checked ? 0 : volume.valueAsNumber, {
    duration: 50,
  })
volume.addEventListener('input', setMaster, { signal })
mute.addEventListener('change', setMaster, { signal })
```

panel's `switch` and `slider` work the same way: change `master.gain` with `rampTo` when they change. Save the choice (`localStorage`) and set it back on load.

### Music that keeps playing across pages

bridge carries an element with `data-bridge-persist` and an `id` from page to page when the next page has its twin: an `<audio data-bridge-persist id="music">` keeps playing, with its position and state, while the rest of the page changes. Its `MediaElementAudioSourceNode` and the context stay too, as the page's script does. (Not tested here: it needs bridge, which jungle doesn't import.)

### Media Session for long audio

For music or a podcast that plays a while, tell the system what is playing, so the lock screen and the media keys show it and control it:

```ts
navigator.mediaSession.metadata = new MediaMetadata({
  title: 'Jungle',
  artist: 'The Witness',
})
navigator.mediaSession.setActionHandler('pause', () => context.suspend())
navigator.mediaSession.setActionHandler('play', () => context.resume())
```

### Ducking

Lower the music while a voice speaks, then bring it back, on a bus of its own between the music and master, so the player's music slider isn't overwritten:

```ts
const duck = new GainNode(context)
music.disconnect()
music.connect(duck).connect(master)

const line = play(narration, voices)
rampTo(context, duck.gain, decibelsToGain(-10), { duration: 200 })
line.ended.then(() => rampTo(context, duck.gain, 1, { duration: 600 }))
```

### Crossfades and music in layers

Layers that must stay together start with the same `when`; each fades with its own `rampTo`:

```ts
const start = context.currentTime + 0.1
const calm = play(calmLoop, music, { loop: true, when: start, signal })
const tense = play(tenseLoop, music, {
  loop: true,
  when: start,
  volume: 0,
  signal,
})
// later, as the danger grows
rampTo(context, calm.volume, 0, { duration: 2000 })
rampTo(context, tense.volume, 1, { duration: 2000 })
```

### A limiter on the way out

The last node before the speakers catches peaks when many sounds add up:

```ts
const limiter = new DynamicsCompressorNode(context, {
  threshold: -3,
  knee: 0,
  ratio: 20,
  attack: 0.003,
  release: 0.25,
})
master.disconnect()
master.connect(limiter).connect(context.destination)
```

### Stereo pan for 2D

A sound placed where its thing is on the screen, `-1` at the left edge, `1` at the right:

```ts
const pan = new StereoPannerNode(context)
pan.connect(effects)
pan.pan.value = (x - width / 2) / (width / 2)
play(explosion, pan)
```

For a thing that moves, `rampTo(context, pan.pan, …, { duration: 20 })` each frame.

### Filters and effects

The platform's nodes, between a sound and its bus: `BiquadFilterNode` (low-pass for underwater or behind a wall), `ConvolverNode` (a room's reverb from an impulse response, loaded with `loadSound`), `DelayNode`, `WaveShaperNode`.

```ts
const muffled = new BiquadFilterNode(context, {
  type: 'lowpass',
  frequency: 400,
})
muffled.connect(effects)
play(voiceLine, muffled)
rampTo(context, muffled.frequency, 20000, { duration: 800 }) // surfacing
```

### A sound at a moment of a theater sequence

theater's sequences take a function as a segment: it runs when the sequence reaches its place, on theater's frame (so up to a frame late), each time through, never on the way back or on a seek:

```ts
import { animate } from '@nexoamigos/nexo/theater/animate'

animate([
  [door, { rotate: ['0deg', '90deg'] }, { duration: 800 }],
  [() => trigger(creak)],
])
```

A function segment takes a place's options too: `[() => trigger(creak), { with: 'opened', delay: 100 }]` after a label `'opened'`. For a sound exactly on time, schedule it on the audio clock when the sequence starts instead: `trigger(creak, { when: toAudioTime(context, performance.now() + 800) })`. Both have a browser test.

### Sounds from markup

panel's `soundPanel(trigger, cues)` plays a cue the page's markup names, on a click unless `data-sound-on` names another event. It takes jungle's `trigger` and your cues as values, so neither module imports the other:

```ts
import { attach, registry } from '@nexoamigos/nexo/panel/core'
import { soundPanel } from '@nexoamigos/nexo/panel/sound'

const click = cue({ sounds: [click1, click2], destination: ui })
const panels = registry({ sound: soundPanel(trigger, { click }) })
attach(document.body, panels, { signal })
```

```html
<button data-panel="sound" data-sound-cue="click">Start</button>
```

A cue name the registry doesn't have, or none, is reported and that button stays silent; the button works the same without it.

### Formats

`loadSound` takes one URL and decodes whatever the browser can. Ogg (Vorbis or Opus) for loops: mp3 encoders pad the start and end with silence, and WebKit leaves the padding in, so an mp3 loop has a gap there. Each project's own pipeline encodes; jungle doesn't.

## Not here

- **An authoring tool like FMOD Studio or Wwise.** `cue` covers their sound events as values in code; a designer's tool with timelines and parameters is a separate program.
- **Time-stretching** (changing speed without changing pitch): the platform has none for buffers, and doing it well is a library of its own. `playbackRate` changes both; a `<audio>`'s `preservesPitch` stretches a media element.
- **Doppler:** removed from Web Audio's `PannerNode`. Change `playbackRate` with the speed of a thing if a game needs it.
- **Choosing the output device** (`setSinkId`): only Chromium has it on an `AudioContext`.
- **Encoding:** each project's build makes its files.

## Why it works this way

- **The platform's graph, as it is.** A bus is a `GainNode` and an effect is the platform's node, so what MDN and every Web Audio guide say applies unchanged, and there is no second model of the same graph to learn or to keep in step. jungle's pieces only do what the platform makes long or easy to get wrong: a voice that cleans up after itself, a fade that can turn, the autoplay dance, sound events, clocks.
- **Values, not managers.** A cue, a voice and a cache are plain values you hold; nothing is registered anywhere. Stopping is a `signal` in sight, as everywhere in Nexo.
- **The audio clock for anything timed.** Timers and frames jitter by milliseconds; the audio clock is exact to the sample. That's why `when` is the clock's own time, and why `toAudioTime` exists.
