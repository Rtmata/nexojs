/**
 * followVideo on a test page, built by Bun as a classic script. The video
 * is 16 × 16, ten frames a second for a second, each frame one grey a
 * step lighter (frame n is luma 16 + 20n): the page gets its bytes and
 * plays them from a blob URL. Each scenario returns what it read back.
 */
import {
  buffer,
  cable,
  followVideo,
  program,
  render,
  texture,
  type Cable,
  type Texture,
} from './index'

const VERTEX = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`

const SAMPLED = `#version 300 es
precision mediump float;
uniform sampler2D u_image;
in vec2 v_uv;
out vec4 color;
void main() { color = texture(u_image, v_uv); }`

/** Two triangles covering the whole surface. */
const FULL = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1])

/** The texture drawn over the whole surface, and the red of its middle pixel. */
function redOf(gpu: Cable, picture: Texture): number {
  render(gpu, {
    program: program(gpu, { vertex: VERTEX, fragment: SAMPLED }),
    attributes: { a_position: { buffer: buffer(gpu, FULL), size: 2 } },
    samplers: { u_image: picture },
    vertices: 6,
  })
  const out = new Uint8Array(4)
  gpu.gl.readPixels(2, 2, 1, 1, gpu.gl.RGBA, gpu.gl.UNSIGNED_BYTE, out)
  return out[0]!
}

/** A muted video of the steps, its first frame ready. */
async function stepsVideo(bytes: number[]): Promise<HTMLVideoElement> {
  const blob = new Blob([new Uint8Array(bytes)], { type: 'video/webm' })
  const video = Object.assign(document.createElement('video'), {
    muted: true,
    playsInline: true,
    src: URL.createObjectURL(blob),
  })
  await new Promise((ready, failed) => {
    video.addEventListener('loadeddata', ready, { once: true })
    video.addEventListener('error', failed, { once: true })
  })
  return video
}

/**
 * Seeks to `seconds` and waits until the frame there is presented. A
 * callback asked after followVideo's runs after it in the same frame, so
 * by then followVideo has uploaded it. Chromium also calls back once with
 * the old frame as the seek starts: that one isn't the frame asked for.
 */
async function seekTo(video: HTMLVideoElement, seconds: number) {
  const frameStart = Math.floor(seconds * 10) / 10 // ten frames a second
  const presented = new Promise<void>((done) => {
    const check = (_: number, frame: VideoFrameCallbackMetadata) => {
      if (Math.abs(frame.mediaTime - frameStart) < 0.06) return done()
      video.requestVideoFrameCallback(check)
    }
    video.requestVideoFrameCallback(check)
  })
  video.currentTime = seconds
  await presented
}

/**
 * The red the browser itself paints of the video now, through a 2D
 * canvas: what the texture should hold. WebKit on Linux paints only the
 * first frame, whatever the video is on, through a canvas as through WebGL.
 */
function paintedRed(video: HTMLVideoElement): number {
  const canvas = Object.assign(document.createElement('canvas'), {
    width: 16,
    height: 16,
  })
  const context = canvas.getContext('2d')!
  context.drawImage(video, 0, 0)
  return context.getImageData(8, 8, 1, 1).data[0]!
}

/** Errors thrown where no one catches them, as a callback's would be. */
function uncaught(): string[] {
  const seen: string[] = []
  addEventListener('error', (event) => seen.push((event as ErrorEvent).message))
  return seen
}

const scenarios = {
  /** The frame a seek shows is uploaded; after the signal aborts, none is. */
  follows: async (bytes: number[]) => {
    const video = await stepsVideo(bytes)
    const gpu = cable(
      Object.assign(document.createElement('canvas'), { width: 4, height: 4 }),
      { signal: new AbortController().signal },
    )
    const picture = texture(gpu, video)
    const follow = new AbortController()
    followVideo(gpu, picture, video, { signal: follow.signal })
    const first = redOf(gpu, picture)
    await seekTo(video, 0.55)
    const followed = redOf(gpu, picture)
    const paintedThere = paintedRed(video)
    follow.abort()
    await seekTo(video, 0.05)
    const afterAbort = redOf(gpu, picture)
    return { first, followed, paintedThere, afterAbort }
  },

  /** Ending the gpu ends the following too: no upload into an ended context. */
  endsWithGpu: async (bytes: number[]) => {
    const errors = uncaught()
    const video = await stepsVideo(bytes)
    const life = new AbortController()
    const gpu = cable(
      Object.assign(document.createElement('canvas'), { width: 4, height: 4 }),
      { signal: life.signal },
    )
    const picture = texture(gpu, video)
    followVideo(gpu, picture, video, {
      signal: new AbortController().signal,
    })
    life.abort()
    await seekTo(video, 0.55)
    return errors
  },

  /** A signal that had already aborted throws: nothing would ever stop it. */
  abortedSignal: async (bytes: number[]) => {
    const video = await stepsVideo(bytes)
    const gpu = cable(
      Object.assign(document.createElement('canvas'), { width: 4, height: 4 }),
      { signal: new AbortController().signal },
    )
    const picture = texture(gpu, video)
    try {
      followVideo(gpu, picture, video, { signal: AbortSignal.abort() })
      return 'no error'
    } catch (error) {
      return (error as Error).message
    }
  },
}

;(window as any).followVideoTest = scenarios
