/** Text as a value: whitespace collapsed (an option with nested markup has line breaks inside). */
export function collapsed(text: string | null): string {
  return (text ?? '').replace(/\s+/g, ' ').trim()
}
