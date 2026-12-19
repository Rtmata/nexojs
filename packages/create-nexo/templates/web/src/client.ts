// The browser script, served at /app.js: bridge's navigation, and the
// panels of the page and of every segment bridge brings in.
import { arrivals, start } from '@nexoamigos/nexo/bridge/client'
import { attach } from '@nexoamigos/nexo/panel/core'
import { panels } from './panels'

// Both run for the page's whole life: nothing ends this signal.
const { signal } = new AbortController()
start({ signal })
arrivals((segment, run) => attach(segment, panels, run), { signal })
