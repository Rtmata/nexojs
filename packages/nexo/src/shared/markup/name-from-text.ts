/**
 * A name made from a text, so the same text gets the same name wherever
 * it is written: omino names a sheet by its rules (`withRules`) and a
 * picture's placeholder class by its URL, bridge an app's own `<style>` by
 * its CSS. FNV-1a, 32 bits, in base 36: a name, not a secret (two texts
 * share one about once in four billion).
 *
 *   nameFromText('omino-rules', '.a { color: red }')   // 'omino-rules-1nzepbk'
 */
export function nameFromText(prefix: string, text: string): string {
  let hash = 0x811c9dc5
  for (let at = 0; at < text.length; at++)
    hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193)
  return `${prefix}-${(hash >>> 0).toString(36)}`
}
