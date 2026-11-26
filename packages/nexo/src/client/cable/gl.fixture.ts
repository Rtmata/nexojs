/**
 * Browsers with WebGL2 for tests, each in the one way it gives a context
 * on a Linux machine without a GPU path for headless browsers:
 * - Chromium in a real window (headless binds to the GPU and fails):
 *   it needs a display (`DISPLAY`), and is skipped without one. Told
 *   to composite on the CPU, as it does in a nested X server (Xephyr)
 *   anyway, it gives a worker its first WebGL context every time;
 *   otherwise it often refuses that first one (cable asks again);
 * - Firefox headless on Mesa's software renderer (llvmpipe);
 * - WebKit headless, as it is.
 */
import { chromium, firefox, webkit, type Browser } from 'playwright'

/** Without a display: given one (Chromium's), Firefox leaves the software path and loses contexts. */
const { DISPLAY: _display, ...headless } = process.env

const SOFTWARE_GL = {
  env: { ...headless, LIBGL_ALWAYS_SOFTWARE: '1', MOZ_WEBGL_FORCE_EGL: '1' },
  firefoxUserPrefs: { 'webgl.force-enabled': true, 'gfx.blocklist.all': -1 },
}

export const glEngines: [string, () => Promise<Browser>, boolean][] = [
  [
    'chromium',
    () =>
      chromium.launch({
        headless: false,
        args: ['--disable-gpu-compositing'],
      }),
    !process.env.DISPLAY,
  ],
  ['webkit', () => webkit.launch(), false],
  ['firefox', () => firefox.launch(SOFTWARE_GL), false],
]

/** Starting a browser can take longer than a test's default 5 s. */
export const LAUNCH = 30_000
