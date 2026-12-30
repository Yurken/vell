// A deliberately small, non-executing subset. Keep macro arguments, escaped
// commands, examples and unmatched references literal in the editable copy.
function argument(raw: string, at: number, open = '{', close = '}') {
  while (/\s/.test(raw[at])) at++
  if (raw[at] !== open) return
  let depth = 1
  const start = ++at
  for (; at < raw.length; at++) {
    if (raw[at] === '\\') at++
    else if (raw[at] === '%') return
    else if (raw[at] === open) depth++
    else if (raw[at] === close && !--depth) return { value: raw.slice(start, at), end: at + 1 }
  }
}

type Token = {
  type: 'title' | 'cite' | 'start' | 'end' | 'documentTitle' | 'makeTitle'
  start: number
  end: number
  value: string
}
export function texTokens(raw: string) {
  const items: Token[] = []
  const syntax = /%[^\n\r]*|\\(?:[A-Za-z]+|.)|[{}]/g
  let depth = 0
  let hit
  while ((hit = syntax.exec(raw))) {
    const word = hit[0]
    const start = hit.index
    if (word === '{') depth++
    if (word === '}') depth = Math.max(0, depth - 1)
    if (word === '\\verb') {
      const at = syntax.lastIndex + Number(raw[syntax.lastIndex] === '*')
      const end = raw.indexOf(raw[at], at + 1)
      if (end < 0) break
      syntax.lastIndex = end + 1
    }
    if (depth || word[0] !== '\\') continue
    if (word === '\\title') {
      const arg = argument(raw, syntax.lastIndex)
      if (arg) {
        items.push({ type: 'documentTitle', start, ...arg })
        syntax.lastIndex = arg.end
      }
    } else if (word === '\\maketitle') {
      items.push({ type: 'makeTitle', start, end: syntax.lastIndex, value: '' })
    } else if (word === '\\begin' || word === '\\end') {
      const env = argument(raw, syntax.lastIndex)
      if (!env) continue
      if (env.value === 'document') {
        items.push({ type: word === '\\begin' ? 'start' : 'end', start, ...env })
      } else if (
        word === '\\begin' &&
        /^(?:verbatim\*?|lstlisting|minted|comment|Verbatim)$/.test(env.value)
      ) {
        const stop = '\\end{' + env.value + '}'
        const at = raw.indexOf(stop, env.end)
        if (at < 0) break
        syntax.lastIndex = at + stop.length
      }
    } else if (/^\\(?:chapter|(?:sub){0,2}section)$/.test(word)) {
      const at = syntax.lastIndex + Number(raw[syntax.lastIndex] === '*')
      const arg = argument(raw, argument(raw, at, '[', ']')?.end ?? at)
      if (arg?.value.trim()) {
        items.push({ type: 'title', start, ...arg })
        syntax.lastIndex = arg.end
      }
    } else if (/^\\(?:cite|citep|citet|parencite|textcite|autocite)$/.test(word)) {
      const arg = argument(raw, syntax.lastIndex)
      if (arg) {
        items.push({ type: 'cite', start, ...arg })
        syntax.lastIndex = arg.end
      }
    }
    if (items.length > 12000) return
  }
  return items
}
