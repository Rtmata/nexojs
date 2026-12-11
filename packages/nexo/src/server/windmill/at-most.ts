/**
 * `work` for each item, at most `limit` running at once, the answers in
 * the items' order. Starting thousands at once (a brotli encoder for each
 * page of a big site) holds the memory of every one of them together.
 *
 *   const copies = await mapAtMost(files, 8, (file) => compress(file))
 */
export async function mapAtMost<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const answers: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const at = next++
      answers[at] = await work(items[at]!)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  )
  return answers
}
