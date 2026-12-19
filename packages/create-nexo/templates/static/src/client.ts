// The browser script, served at /app.js: the panels the page names.
import { attach } from '@nexoamigos/nexo/panel/core'
import { panels } from './panels'

// The panels live as long as the page: nothing ends this signal.
const { signal } = new AbortController()
attach(document.body, panels, { signal })
