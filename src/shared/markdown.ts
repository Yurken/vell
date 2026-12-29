import { GFM, parser, type MarkdownConfig } from '@lezer/markdown'

// Let Markdown consume escapes, code spans and fences before considering "$".
// Treat TeX as one token so underscores and stars inside it are never emphasis.
const liveMath: MarkdownConfig = {
  defineNodes: ['InlineMath', 'DisplayMath'],
  parseInline: [
    {
      name: 'TeX',
      parse(cx, next, pos) {
        if (next !== 36 || cx.char(pos - 1) === 36) return -1
        const block = cx.char(pos + 1) === 36
        const sample = cx.slice(pos, Math.min(pos + 2053, cx.end))
        const match = block
          ? /^\$\$((?:\\[^\n]|[^$\\])+)\$\$(?!\$)/.exec(sample)
          : /^\$(?!\s)((?:\\[^\n]|[^$\\\n])+)\$(?![\d$])/.exec(sample)
        if (!match || !match[1].trim() || match[1].length > 2048 || (!block && /\s$/.test(match[1])))
          return -1
        return cx.addElement(cx.elt(block ? 'DisplayMath' : 'InlineMath', pos, pos + match[0].length))
      },
    },
  ],
}

export const markdownParser = parser.configure([GFM, liveMath])
export type MarkdownNode = ReturnType<typeof markdownParser.parse>['topNode']

export function tableAlignment(node: MarkdownNode, source: string) {
  const delimiter = node.getChild('TableDelimiter')!
  return source
    .slice(delimiter.from, delimiter.to)
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((part) => (/:\s*$/.test(part) ? (/^\s*:/.test(part) ? 'center' : 'right') : 'left'))
}

// Lezer omits empty TableCell nodes. Delimiters keep blank columns in place.
export function tableCells(line: MarkdownNode) {
  const cells: { node?: MarkdownNode; offset: number }[] = []
  let pending: MarkdownNode | undefined
  for (let item = line.firstChild; item; item = item.nextSibling) {
    if (item.name === 'TableCell') pending = item
    if (item.name === 'TableDelimiter' && item.from !== line.from) {
      cells.push({ node: pending, offset: pending?.from ?? item.from })
      pending = undefined
    }
  }
  if (pending) cells.push({ node: pending, offset: pending.from })
  return cells
}
