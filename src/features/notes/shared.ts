import type { Note, Paper } from '../../shared/model'

export function noteTitle(note: Note) {
  const title = note.text
    .trim()
    .split(/\r?\n/, 1)[0]
    .replace(/^#{1,6}\s+/, '')
  return title || note.source?.quote || '未命名笔记'
}

export function searchNotes(notes: Note[], papers: Paper[], query: string) {
  const words = query.normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return notes
  const titles = new Map(papers.map((p) => [p.id, p.title]))
  return notes.filter((note) => {
    const source = note.source
    const text = [note.text, source?.quote, source ? titles.get(source.paperId) : '']
      .join('\n')
      .normalize('NFKC')
      .toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

export function noteMarkdown(note: Note, papers: Paper[]) {
  const { source, text } = note
  if (!source) return text
  const paper = papers.find((p) => p.id === source.paperId)
  const citation = [
    paper?.title ?? '缺少文献',
    paper?.authors,
    paper?.year,
    paper?.doi,
    '第 ' + source.page + ' 页',
  ]
    .filter(Boolean)
    .join(' · ')
  const original = source.quote
    .trim()
    .split(/\r\n?|\n/)
    .map((line) => '> ' + line)
    .join('\n')
  return [text, '---', '来源　' + citation, original].join('\n\n') + '\n'
}

export type Chunk = { kind: 'heading' | 'paragraph' | 'quote' | 'list'; text: string; level: number }

// Interpret only the supported plain Markdown blocks. Never parse input as HTML.
export function previewBlocks(markdown: string) {
  const blocks: Chunk[] = []
  let lines: string[] = []
  const flush = () => {
    if (lines.length) blocks.push({ kind: 'paragraph', text: lines.join('\n'), level: 0 })
    lines = []
  }
  for (const line of markdown.split(/\r\n?|\n/)) {
    const heading = /^(#{1,6})\s+(.+)$/.exec(line)
    const quote = /^>\s?(.*)$/.exec(line)
    const item = /^\s*[-*+]\s+(.+)$/.exec(line)
    if (heading || quote || item || !line.trim()) flush()
    if (heading) blocks.push({ kind: 'heading', text: heading[2], level: heading[1].length })
    else if (quote) blocks.push({ kind: 'quote', text: quote[1], level: 0 })
    else if (item) blocks.push({ kind: 'list', text: item[1], level: 0 })
    else if (line.trim()) lines.push(line)
  }
  flush()
  return blocks
}
