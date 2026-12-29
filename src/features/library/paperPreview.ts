import type { Paper } from '../../shared/model'
import { recognize } from './recognition'

export type PaperPreview = {
  title?: string
  authors?: string
  year?: string
  venue?: string
  excerpt?: string
  pages?: number
}

type Piece = { str: string; transform: number[]; width: number; height: number }
type Line = { text: string; y: number; height: number; parts: Piece[] }
const clean = (s: string) =>
  s
    .normalize('NFC')
    .replace(/[\ufb00-\ufb06]/g, (letter) => letter.normalize('NFKC'))
    .replace(/[\u00ad\u200b]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
const join = (lines: string[]) =>
  clean(
    lines
      .join('\n')
      .replace(/([a-z])-\n(?=[a-z])/g, '$1')
      .replace(/-\n/g, '-'),
  )

// Use the baseline rather than PDF text runs. Small caps, ligatures and
// affiliation superscripts are frequently separate runs within one word.
function byLine(items: (Piece | { type: string })[]) {
  const lines: Line[] = []
  for (const part of items.slice(0, 2500)) {
    if (
      !('str' in part) ||
      !part.str ||
      ((Math.abs(part.transform[0]) < 1 || part.height < 5) && part.str.trim())
    )
      continue
    const y = part.transform[5]
    const prev = lines.at(-1)
    if (prev && Math.abs(prev.y - y) < Math.max(2, prev.height * 0.48)) {
      prev.height = Math.max(prev.height, part.height)
      prev.parts.push(part)
    } else if (part.str.trim()) lines.push({ y, height: part.height, parts: [part], text: '' })
  }
  for (const line of lines) {
    line.text = clean(line.parts.map((p) => p.str).join(''))
  }
  return lines
}

function titleLine(line: Line, size: number) {
  if (/[a-z]/.test(line.text) || !/[A-Z]{3}/.test(line.text)) return line.text
  return clean(line.parts.map((p) => (p.height < size * 0.9 ? p.str.toLowerCase() : p.str)).join(''))
}

function authorLine(line: Line) {
  let names = ''
  let end = 0
  for (const p of line.parts) {
    if (p.height < line.height * 0.8) continue
    const text = p.str.replace(/[†‡∗*⁰¹²³⁴⁵⁶⁷⁸⁹]/g, '')
    if (!text.trim()) continue
    const gap = p.transform[4] - end
    if (names && !/^[,;]/.test(text.trim()) && gap > line.height * 0.18)
      names += gap > line.height * 0.85 && !/[,;]$/.test(names.trim()) ? ', ' : ' '
    names += text
    end = p.transform[4] + p.width
  }
  const text = clean(names)
    .replace(/\s*([,;])\s*/g, '$1 ')
    .trim()
  if (
    /[\d@{}=:]|abstract|university|institute|department|college|laborator|school |research |proceedings|copyright/i.test(
      text,
    ) ||
    text.length > 280
  )
    return ''
  if (!/^(?:\p{Lu}[\p{L}.’'-]*\s+\p{Lu}|\p{Script=Han}{2,5}(?:[,;、 ]|$))/u.test(text)) return ''
  return text
}

function frontMatter(lines: Line[]) {
  const head = lines.filter((l) => !/^highlights$/i.test(l.text)).slice(0, 16)
  const size = Math.max(...head.filter((l) => l.height <= 38 && l.text.length > 4).map((l) => l.height))
  const start = head.findIndex((l) => l.height === size && l.text.length > 4)
  if (start < 0 || size < 11.8 || !lines.some((l) => l.text.length > 24 && l.height <= size * 0.84)) return {}
  const title = [titleLine(head[start], size)]
  let end = start + 1
  while (end < head.length && end - start < 5) {
    const line = head[end]
    const gap = head[end - 1].y - line.y
    if (
      gap <= 0 ||
      gap > size * (line.height > size * 0.95 ? 2.05 : 1.58) ||
      line.height < size * 0.79 ||
      /^(?:abstract|摘要)/i.test(line.text)
    )
      break
    title.push(titleLine(line, size))
    end++
  }
  const value = join(title).replace(/\s*∗$/, '')
  if (value.length < 9 || value.length > 280 || /@|^https?:|^arxiv:|^proceedings of|^abstract/i.test(value))
    return {}
  const first = head[end]
  if (!first || first.height >= size * 0.98 || first.y >= head[end - 1].y) return { title: value }
  const names = head
    .slice(end, end + 12)
    .filter((l) => Math.abs(l.y - first.y) < 2)
    .map(authorLine)
    .filter(Boolean)
  const next = head[end + 1]
  if (
    names.length === 1 &&
    next &&
    Math.abs(first.height - next.height) < 0.5 &&
    first.y - next.y < first.height * 1.6 &&
    first.y > next.y
  ) {
    const second = authorLine(next)
    if (second) names.push(second)
  }
  return { title: value, authors: names.join(', ').replace(/,\s*,/g, ',').replace(/[,;]$/, '') }
}

function abstractStart(lines: Line[]) {
  const heading = /^(?:abstract\b|摘\s*要)[\s.:：—–-]*/i
  const start = lines.findIndex((line) => heading.test(line.text))
  if (start < 0) return
  const parts = [lines[start].text.replace(heading, '')]
  for (const line of lines.slice(start + 1, start + 45)) {
    if (
      /^(?:(?:1|I)\.?\s*)?(?:introduction\b|keywords?\b|index terms|引言|关键词|CCS concepts)|^©|^arXiv:/i.test(
        line.text,
      )
    )
      break
    parts.push(line.text)
  }
  const text = join(parts)
  if (text.length >= 24) return text.length > 650 ? text.slice(0, 650).replace(/\s+\S*$/, '') + '…' : text
}

export function previewOf(
  info: unknown,
  xmp: unknown,
  items: (Piece | { type: string })[],
  pages: number,
): PaperPreview {
  const lines = byLine(items)
  const front = frontMatter(lines)
  const meta = Object.fromEntries(recognize(info, xmp, '').map((s) => [s.key, s.value]))
  const title =
    meta.title &&
    meta.title.length <= 300 &&
    !/^(?:microsoft (?:word|powerpoint)|latex|untitled|science journals|arxiv:)|\.(?:pdf|docx?|tex)$/i.test(
      meta.title,
    )
      ? meta.title
      : front.title
  const venue = lines
    .filter((l) => /published as|conference|proceedings|accepted (?:at|by)/i.test(l.text))
    .map((l) =>
      l.text
        .match(
          /(?:Published as (?:a )?(?:conference )?paper at |\()([A-Z][A-Za-z-]{0,12}[A-Z][A-Za-z-]{1,10}) (20\d\d)\b/,
        )
        ?.slice(1),
    )
    .find(Boolean)
  const journal = /woodstock|conference'17|publishing group|^proceedings of acm conference\b|[�]/i.test(
    meta.venue,
  )
    ? ''
    : meta.venue
  const authors =
    meta.authors && !/\d|@|universit|institute/i.test(meta.authors) && meta.authors.length < 600
      ? meta.authors
      : front.authors
  return {
    title,
    authors,
    venue: journal || venue?.[0],
    year: meta.year || venue?.[1],
    excerpt: abstractStart(lines),
    pages,
  }
}

// Never persist guesses or overwrite edited bibliography. A filename remains
// searchable even when a better title is available in this view.
export function libraryPaper(paper: Paper, preview?: PaperPreview): Paper {
  const stem = paper.fileName.replace(/\.pdf$/i, '')
  const raw = paper.title === stem || paper.title === paper.fileName
  const suffix = stem.match(/(?:^|[_\s(.-])((?:19|20)\d{2})\)?$/)
  const year = paper.year || preview?.year || suffix?.[1] || ''
  const name = stem.includes('_')
    ? stem
        .replace(/_(?:19|20)\d{2}$/, '')
        .replace(/_+/g, ' ')
        .trim()
    : stem
  const title = raw ? preview?.title || name || paper.title : paper.title
  if (!preview && title === paper.title && year === paper.year) return paper
  return {
    ...paper,
    title,
    year,
    authors: paper.authors || preview?.authors || '',
    venue: paper.venue || preview?.venue,
    abstract: paper.abstract || preview?.excerpt,
  }
}
