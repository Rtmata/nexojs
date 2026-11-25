import { panel } from '../panel'
import { string, type Param } from '../params'

/**
 * What `soundPanel` needs from a sound trigger, as a value: the audio
 * module's `trigger` fits as it is, whatever its cues are. panel imports
 * no audio module.
 */
export type TriggerPiece<C> = (cue: C) => unknown

/**
 * Sound: the element plays one of `cues` through `trigger` each time its
 * event reaches it. `data-sound-cue` names which, by its key in `cues`
 * (required: missing, or a name `cues` hasn't, it is reported and the
 * element stays off); `data-sound-on` is the DOM event (`click`). The
 * sound only adds to what the element does: it works beside other panels
 * (`data-panel="sound dialog"`), and the page is the same without it.
 *
 *   registry({ sound: soundPanel(trigger, { primary, secondary, icon }) })
 *   <button data-panel="sound" data-sound-cue="primary">Play</button>
 *   <button {...panels.markup({ sound: { cue: 'primary' } })}>Play</button>
 */
export function soundPanel<K extends string, C>(
  trigger: TriggerPiece<C>,
  cues: Record<K, C>,
) {
  const names = Object.keys(cues) as K[]
  return panel({
    params: { cue: cueNamed(names), on: string('click') },
    connect(el, { cue, on }, { signal }) {
      if (cue === null)
        throw new Error(
          `panel: sound: <${el.localName} data-panel="sound"> needs data-sound-cue, one of ${names.join(', ')}`,
        )
      el.addEventListener(on, () => trigger(cues[cue]), { signal })
    },
  })
}

/**
 * Which cue, by its name: `null` when missing, for `connect` to say it
 * is needed (the defaults are read with nothing, so this can't throw
 * then); a name that isn't one of `names` is refused where it is read.
 */
function cueNamed<K extends string>(names: readonly K[]): Param<K | null> {
  return {
    parse(text, where) {
      if (text === null || names.includes(text as K)) return text as K | null
      throw new Error(
        `panel: ${where}: expected one of ${names.join(', ')}, got "${text}"`,
      )
    },
    write: (cue) => cue,
  }
}
