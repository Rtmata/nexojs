import type { Cable } from './cable'
import type { Texture } from './texture'
import { upload } from './upload'

/**
 * Keeps `texture` showing `video`: the frame it is on now, then every new
 * frame the video presents (playing, or after a seek), until `signal` or
 * the gpu's signal aborts. A paused video costs nothing. It asks the
 * video itself (`requestVideoFrameCallback`), as Pixi's and three's video
 * textures do, so a frame is uploaded once, when it changes.
 *
 *   const clip = await loadVideo('/intro.webm', { signal })
 *   const screen = cable.texture(gpu, clip)
 *   followVideo(gpu, screen, clip, { signal })
 *   await clip.play()
 */
export function followVideo(
  gpu: Cable,
  texture: Texture,
  video: HTMLVideoElement,
  options: { readonly signal: AbortSignal },
): void {
  const life = AbortSignal.any([options.signal, gpu.signal])
  if (life.aborted)
    throw new Error(
      "cable: followVideo: its signal had already aborted (its own, or its gpu's), so it would follow nothing; give it a signal that is still running",
    )
  if (video.readyState >= video.HAVE_CURRENT_DATA) upload(gpu, texture, video) // it may have moved since the texture was made
  let asked = 0
  const next = () => {
    upload(gpu, texture, video)
    asked = video.requestVideoFrameCallback(next)
  }
  asked = video.requestVideoFrameCallback(next)
  life.addEventListener('abort', () => video.cancelVideoFrameCallback(asked), {
    once: true,
  })
}
