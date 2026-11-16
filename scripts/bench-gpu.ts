/**
 * Which GPU a benchmark's Chromium draws with, chosen by the
 * `NEXO_BENCH_GPU` environment variable: unset is the browser's own
 * choice; `nvidia` asks for the NVIDIA card of a laptop that has two
 * (PRIME offload, on Linux). Shared by every benchmark runner, so it
 * imports nothing of Nexo's.
 *
 *   NEXO_BENCH_GPU=nvidia DISPLAY=:1 bun packages/nexo/src/client/island/scene.bench.ts
 */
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
 */
export function benchLaunch(): LaunchOptions {
  if (asked !== 'nvidia') return { headless: false }
  return {
    headless: false,
    args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist'],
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
