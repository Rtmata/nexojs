/**
 * The message that refuses two browser scripts at one path: only the first
 * would ever answer, and a page names only one. `undefined` when every path
 * is its own. keep's start and windmill's build both throw it.
 */
export function samePathProblem(
  scripts: readonly { readonly entry: string; readonly at: string }[],
): string | undefined {
  for (const [index, { entry, at }] of scripts.entries()) {
    const twin = scripts.slice(0, index).find((s) => s.at === at)
    if (twin)
      return `scripts at "${at}" (${entry}) and scripts at "${at}" (${twin.entry}) share a path; give one another path`
  }
  return undefined
}
