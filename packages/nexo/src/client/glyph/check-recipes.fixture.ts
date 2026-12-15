/**
 * checkRecipes on a test page: built by Bun as a classic script. Two
 * recipes are called; only one has its sheet on the page, as omino puts
 * it in the browser: adopted. The warnings are kept for the test to read.
 */
import { PAGE_SHEET } from '../../shared/markup/vocabulary'
import { recipe } from '../../shared/glyph/recipe'
import { adopt } from '../sheets/named-sheets'
import { checkRecipes } from './check-recipes'

const warnings: string[] = []
console.warn = (message: string) => warnings.push(message)

const listed = recipe('listed', {
  vars: {},
  base: () => ({ display: 'block' }),
})
const forgotten = recipe('forgotten', {
  vars: {},
  base: () => ({ display: 'block' }),
})

;(window as any).glyph = {
  run: async () => {
    const controller = new AbortController()
    checkRecipes({ signal: controller.signal })
    listed()
    forgotten()
    forgotten() // once per recipe
    adopt({ kind: PAGE_SHEET, name: listed.name, css: listed.css }, 'omino') // omino, right after the template
    await Promise.resolve()
    controller.abort()
    recipe('after', { vars: {}, base: () => ({}) })() // stopped: no warning
    await Promise.resolve()
    return warnings
  },
}
