import { safeMath } from './texMath'

// Translate supported LaTeX into the bounded text grammar used by both renderers.
// Keep the actual editor value untouched so selection offsets and undo stay stable.
function inline(text: string) {
  return text.replace(/\$[^$\r\n]+\$|\\\(([^$\r\n]{1,1024}?)\\\)|\\([%&#_{}])/g, (token, math, escaped) => {
    if (escaped) return escaped
    if (math && safeMath(math.trim())) return '$' + math.trim() + '$'
    return token
  })
}

function tabular(source: string) {
  const lines = source
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines[0] === '\\begin{center}' && lines.at(-1) === '\\end{center}') {
    lines.shift()
    lines.pop()
  }
  const layout = /^\\begin\{tabular\}\{([lcr]{2,12})\}$/.exec(lines.shift() ?? '')?.[1]
  if (!layout || lines.pop() !== '\\end{tabular}' || lines.length > 104 || source.includes('|')) return
  if (lines[0] === '\\toprule') lines.shift()
  if (lines[1] === '\\midrule') lines.splice(1, 1)
  if (lines.at(-1) === '\\bottomrule') lines.pop()
  if (lines.length < 2 || lines.length > 101) return
  const rows = []
  for (const line of lines) {
    if (!line.endsWith('\\\\')) return
    const cells = line
      .slice(0, -2)
      .split(/(?<!\\)&/)
      .map((cell) => inline(cell.trim()))
    if (cells.length !== layout.length || cells.some((cell) => cell.includes('\\\\'))) return
    rows.push('|' + cells.join('|') + '|')
  }
  const rule = [...layout].map((c) => (c === 'c' ? ':---:' : c === 'r' ? '---:' : '---'))
  rows.splice(1, 0, '|' + rule.join('|') + '|')
  return rows.join('\n')
}

export function texInput(text: string) {
  const raw = text.replace(/\r\n/g, '\n')
  if (!raw.includes('\\')) return raw
  const value = raw.trim()
  if (value.startsWith('\\begin{tabular}') || value.startsWith('\\begin{center}'))
    return tabular(value) ?? raw
  if (value.startsWith('\\[') && value.endsWith('\\]')) {
    const math = value.slice(2, -2).trim().replace(/\n/g, ' ')
    return safeMath(math) ? '$$' + math + '$$' : raw
  }
  if (value.startsWith('\\begin{equation}') && value.endsWith('\\end{equation}')) {
    const body = value.slice('\\begin{equation}'.length, -'\\end{equation}'.length)
    const label = /\\label\{(eq:[a-zA-Z][a-zA-Z0-9_-]{0,39})\}/.exec(body)
    if (label) {
      const math = body.replace(label[0], '').trim().replace(/\n/g, ' ')
      if (safeMath(math)) return '$$' + math + '$$ {#' + label[1] + '}'
    }
    return raw
  }
  return inline(raw)
}
