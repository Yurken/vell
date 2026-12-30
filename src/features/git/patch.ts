export type Line = {
  old?: number
  next?: number
  text: string
  kind: 'add' | 'remove' | 'same' | 'meta' | 'file'
}

export function parsePatch(patch: string) {
  let old = 0,
    next = 0,
    added = 0,
    removed = 0
  let hunk = false
  const lines: Line[] = []
  for (const text of patch.replace(/\n$/, '').split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
    if (header) {
      old = Number(header[1])
      next = Number(header[2])
      hunk = true
      lines.push({ kind: 'meta', text })
    } else if (text.startsWith('diff ')) {
      hunk = false
      lines.push({ kind: 'file', text: text.replace(/^diff --git a\/(.+) b\/\1$/, '$1') })
    } else if (hunk && text.startsWith('+')) {
      lines.push({ kind: 'add', next: next++, text })
      added++
    } else if (hunk && text.startsWith('-')) {
      lines.push({ kind: 'remove', old: old++, text })
      removed++
    } else if (hunk && text.startsWith(' ')) {
      lines.push({ kind: 'same', old: old++, next: next++, text })
    } else if (text && !/^(?:index |--- |\+\+\+ )/.test(text)) {
      lines.push({ kind: 'meta', text })
    }
  }
  return { lines, added, removed }
}

export type Pair = { left?: Line; right?: Line }
export function pairLines(lines: Line[]) {
  const pairs: Pair[] = []
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]
    if (line.kind === 'remove' || line.kind === 'add') {
      const start = i
      while (lines[i]?.kind === 'remove') i++
      const middle = i
      while (lines[i]?.kind === 'add') i++
      for (let k = 0; k < Math.max(middle - start, i - middle); k++) {
        pairs.push({
          left: start + k < middle ? lines[start + k] : undefined,
          right: middle + k < i ? lines[middle + k] : undefined,
        })
      }
    } else {
      pairs.push({ left: line, right: line.kind === 'same' ? line : undefined })
      i++
    }
  }
  return pairs
}
