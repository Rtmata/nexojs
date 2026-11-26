/**
 * Which GPU a benchmark's Chromium draws with, chosen by the
 * `NEXO_BENCH_GPU` environment variable: unset is the browser's own
 * choice; `nvidia` asks for the NVIDIA card of a laptop that has two
 * (PRIME offload, on Linux). Shared by every benchmark runner, so it
 * imports nothing of Nexo's.
 *
 *   NEXO_BENCH_GPU=nvidia DISPLAY=:1 bun packages/nexo/src/client/island/scene.bench.ts
 */
import { availableParallelism, loadavg } from 'node:os'
import type { LaunchOptions, Page } from 'playwright'

const asked = process.env.NEXO_BENCH_GPU
if (asked !== undefined && asked !== 'nvidia')
  throw new Error(
    `bench: NEXO_BENCH_GPU is "${asked}"; write nvidia, or leave it unset for the browser's own GPU`,
  )

/**
 * The options to launch Chromium with, in a real window. For NVIDIA:
 * ANGLE over EGL is the one path found to reach the card from
 * Playwright's Chromium, the blocklist would refuse the card, and the
 * two variables point EGL at NVIDIA's driver.
 *
 * In a window, Chromium composites on the CPU: on a laptop whose screen
 * the other GPU drives (PRIME offload), NVIDIA's EGL has no config for
 * the window ("No suitable EGL configs found"), and GLX's visual is
 * refused too. So every frame reads WebGL's buffer back (about 1.3 ms)
 * and waits for the GPU, and whatever else runs shows in the frame times:
 * a busy machine is refused. Headless composites on the GPU, but its
 * frames then stop waiting for the GPU at all. The NVIDIA launch says
 * so up front (`--disable-gpu-compositing`), as the tests' Chromium
 * does: its frames are composited where they already were. The
 * browser's own GPU is launched as it was: whether its window composites
 * on the GPU isn't measured, and the flag could change its numbers.
 */
export function benchLaunch(): LaunchOptions {
  const busy = tooBusy({ load: loadavg()[0]!, cores: availableParallelism() })
  if (busy) throw new Error(busy)
  if (asked !== 'nvidia') return { headless: false }
  return {
    headless: false,
    args: [
      '--use-angle=gl-egl',
      '--ignore-gpu-blocklist',
      '--disable-gpu-compositing',
    ],
    env: {
      ...process.env,
      __NV_PRIME_RENDER_OFFLOAD: '1',
      __EGL_VENDOR_LIBRARY_FILENAMES:
        '/usr/share/glvnd/egl_vendor.d/10_nvidia.json',
    },
  }
}

/**
 * The GPU `page` draws with, as WebGL names it. Throws when NVIDIA was
 * asked and something else answered: numbers from the wrong GPU would
 * look like real ones.
 */
export async function benchGpu(page: Page): Promise<string> {
  const name = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')!
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return info
      ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER))
  })
  if (asked === 'nvidia' && !/nvidia/i.test(name))
    throw new Error(
      `bench: NEXO_BENCH_GPU=nvidia, but the browser draws with "${name}"; check the NVIDIA driver and that DISPLAY and XAUTHORITY reach the X server`,
    )
  return name
}

/**
 * Why the machine is too busy to measure on, or `null` when it is quiet
 * enough: more than a quarter of the cores already running (the load
 * average over the last minute), and the bench's own browser shares them.
 */
export function tooBusy(machine: {
  readonly load: number
  readonly cores: number
}): string | null {
  const most = machine.cores / 4
  if (machine.load <= most) return null
  return `bench: the machine is busy (load average ${machine.load.toFixed(2)} over the last minute, more than a quarter of its ${machine.cores} cores): what else runs would show in the frame times; close it and try again`
}
