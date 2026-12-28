type Change = { kind: 'add' | 'remove' | 'same'; text: string }
function lines(text: string) {
  const parts = text.split('\n')
  const last = parts.pop()!
  const result = parts.map((s) => s + '\n')
  if (last) result.push(last)
  return result
}

// Trim shared edges first. Bound the LCS table for large logs, then display
// replacement blocks with all original lines instead of freezing the editor.
export function compareLines(before: string, after: string) {
  const a = lines(before)
  const b = lines(after)
  const chunks: Change[] = []
  function append(kind: Change['kind'], line: string) {
    const prefix = kind === 'remove' ? '− ' : kind === 'add' ? '+ ' : '  '
    const ending = line.endsWith('\r\n') ? ' ␍\n' : line.endsWith('\n') ? '\n' : ' ∎\n'
    const text = prefix + line.replace(/\r?\n$/, '') + ending
    const tail = chunks.at(-1)
    if (tail?.kind === kind) tail.text += text
    else chunks.push({ kind, text })
  }
  let start = 0
  let endA = a.length
  let endB = b.length
  while (start < endA && a[start] === b[start]) {
    append('same', a[start++])
  }
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  const width = endB - start + 1
  const size = (endA - start + 1) * width
  const table = size <= 1_000_000 ? new Uint16Array(size) : null
  const index = (i: number, j: number) => (i - start) * width + (j - start)
  if (table) {
    for (let i = endA - 1; i >= start; i--) {
      for (let j = endB - 1; j >= start; j--) {
        const k = index(i, j)
        table[k] = a[i] === b[j] ? table[k + width + 1] + 1 : Math.max(table[k + width], table[k + 1])
      }
    }
  }
  let i = start
  let j = start
  while (i < endA || j < endB) {
    const k = index(i, j)
    if (i < endA && j < endB && a[i] === b[j]) {
      append('same', a[i++])
      j++
    } else if (i < endA && (j === endB || !table || table[k + width] >= table[k + 1])) {
      append('remove', a[i++])
    } else append('add', b[j++])
  }
  for (; i < a.length; i++) append('same', a[i])
  return chunks
}
