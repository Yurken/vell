import type { Block, Draft } from '../../shared/model'
import { texInput } from './texInput'
import { safeMath } from './texMath'

export const escapeTex = (s: string) =>
  s
    .replace(/\p{Cc}/gu, (ch) => (ch === '\n' || ch === '\t' ? ch : ' '))
    .replace(
      /[\\%$&#{}_~^]/g,
      (ch) =>
        ({
          '\\': '\\textbackslash{}',
          '~': '\\textasciitilde{}',
          '^': '\\textasciicircum{}',
        })[ch] ?? '\\' + ch,
    )

function display(value: string) {
  const match = /^\$\$([^$]+)\$\$(?:\s*\{#(eq:[a-zA-Z][a-zA-Z0-9_-]{0,39})\})?$/.exec(value)
  const math = match?.[1].trim().replace(/\r?\n/g, ' ')
  if (math && safeMath(math)) return { math, label: match?.[2] }
}

export function equationLabels(blocks: Block[]) {
  const labels = new Map<string, number>()
  for (const b of blocks) {
    if (b.section || (!b.text.includes('$$') && !b.text.includes('\\begin{equation}'))) continue
    const key = display(texInput(b.text).trim())?.label
    if (key) labels.set(key, 1 + (labels.get(key) ?? 0))
  }
  return labels
}

function table(value: string) {
  if (!value.startsWith('|')) return
  const lines = value.split(/\r?\n/)
  if (lines.length < 3 || lines.length > 102) return
  const cells: string[][] = []
  for (const line of lines) {
    const row = line.trim()
    if (!row.startsWith('|') || !row.endsWith('|')) return
    const fields = row
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim())
    if (fields.length < 2 || fields.length > 12 || (cells.length && fields.length !== cells[0].length)) return
    cells.push(fields)
  }
  const [header, rule, ...rows] = cells
  if (!rule.every((cell) => /^:?-{3,}:?$/.test(cell))) return
  const layout = rule.map((cell) => (!cell.endsWith(':') ? 'l' : cell.startsWith(':') ? 'c' : 'r')).join('')
  return { header, layout, rows }
}

export function texParagraph(block: Block, labels: Map<string, number>) {
  if (block.section) return { body: escapeTex(block.text.replace(/\r\n/g, '\n')), kind: 'section' }
  const raw = texInput(block.text)
  const trimmed = raw.trim()
  if (trimmed.startsWith('$$')) {
    const eq = display(trimmed)
    if (!eq) return { body: escapeTex(raw), kind: 'text', issue: '公式按原文保留' }
    if (eq.label && labels.get(eq.label) === 1)
      return {
        body: '\\begin{equation}\\label{' + eq.label + '}\n' + eq.math + '\n\\end{equation}',
        kind: 'display',
      }
    return { body: '\\[' + eq.math + '\\]', kind: 'display', issue: eq.label ? '公式编号重复' : undefined }
  }
  let issue = ''
  function literal(text: string) {
    if (!issue && /\\(?:[a-zA-Z]+|[[(])/.test(text)) issue = '未支持的命令按原文保留'
    return escapeTex(text)
  }
  function inline(text: string) {
    let output = '',
      start = 0
    for (const match of text.matchAll(
      /\${2,}|\$([^$\r\n]+)\$|\\eqref\{(eq:[a-zA-Z][a-zA-Z0-9_-]{0,39})\}/g,
    )) {
      const [token, math, key] = match
      if (text[match.index - 1] === '\\') continue
      if (math ? !safeMath(math) || math.trim() !== math : !key || labels.get(key) !== 1) {
        issue = key ? '公式编号未找到或重复' : '公式按原文保留'
        continue
      }
      output += literal(text.slice(start, match.index)) + token
      start = match.index + token.length
    }
    return output + literal(text.slice(start))
  }
  const grid = table(trimmed)
  if (grid) {
    const line = (row: string[]) => row.map(inline).join(' & ') + ' \\\\'
    const body = [
      '\\begin{center}',
      '\\begin{tabular}{' + grid.layout + '}',
      '\\toprule',
      line(grid.header),
      '\\midrule',
      ...grid.rows.map(line),
      '\\bottomrule',
      '\\end{tabular}',
      '\\end{center}',
    ].join('\n')
    return { body, kind: 'table', issue }
  }
  if (trimmed.startsWith('|') && trimmed.includes('\n') && trimmed.includes('---')) issue = '表格按原文保留'
  return { body: inline(raw), kind: 'text', issue }
}

export const texId = (id: string) => (/^[a-zA-Z0-9_-]{1,128}$/.test(id) ? id : 'unknown')

// A revision marker only detects accidental drift. It does not grant any authority:
// import compares every marker and protected TeX span, then re-renders the edits.
export function texRevision(draft: Draft) {
  let stamp = 2166136261
  for (const block of draft.blocks) {
    const text = JSON.stringify([block.id, block.text])
    for (let i = 0; i < text.length; i++) stamp = Math.imul(stamp ^ text.charCodeAt(i), 16777619)
  }
  return texId(draft.id) + '-' + (stamp >>> 0).toString(16)
}
