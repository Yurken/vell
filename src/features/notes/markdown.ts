import type { Note } from '../../shared/model'

export function baseName(name = '') {
  return name.replace(/\.(?:md|markdown|mdown)$/i, '')
}

export function frontMatter(text: string) {
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text)
  if (!match) return { body: text, tags: [] as string[], title: '' }
  const lines = match[1].split(/\r?\n/)
  const unquote = (v: string) => v.trim().replace(/^['"]|['"]$/g, '')
  const title = unquote(lines.find((line) => /^title\s*:/i.test(line))?.replace(/^title\s*:/i, '') ?? '')
  const tags: string[] = []
  for (const [index, line] of lines.entries()) {
    if (!/^tags?\s*:/i.test(line)) continue
    const values = line
      .replace(/^tags?\s*:/i, '')
      .trim()
      .replace(/^\[|\]$/g, '')
    if (values) tags.push(...values.split(/[,，]/))
    else
      for (let i = index + 1; i < lines.length && /^\s*-\s/.test(lines[i]); i++)
        tags.push(lines[i].replace(/^\s*-\s/, ''))
  }
  return {
    body: text.slice(match[0].length),
    tags: tags
      .map(unquote)
      .map((t) => t.replace(/^#/, ''))
      .filter(Boolean),
    title,
  }
}

export function markdownTitle(text: string) {
  const { title, body } = frontMatter(text)
  const first = body.trim().split(/\r?\n/, 1)[0]
  const heading = /^#{1,6}\s+(.+)/
    .exec(first)?.[1]
    ?.replace(/\s+#+$/, '')
    .trim()
  return { title: title || heading, first }
}

export function noteTitle(note: Note) {
  const custom = note.title?.trim()
  if (custom) return custom
  const { title, first } = markdownTitle(note.text)
  return (
    title ||
    baseName(note.fileName) ||
    first ||
    note.source?.quote ||
    (note.source?.textRegion ? '文字标注' : note.source?.rect ? '框选标注' : '未命名笔记')
  )
}

export type Token = { kind: 'text' | 'link' | 'tag' | 'code'; value: string; title?: string }
const tagPattern = /^#[\p{L}\p{N}_][\p{L}\p{N}\p{M}_-]*(?:\/[\p{L}\p{N}\p{M}_-]+)*/u

// Parse plain inline Markdown only. No remote images, HTML or scripts are loaded.
export function inline(text: string): Token[] {
  const tokens: Token[] = []
  let start = 0
  function append(index: number, length: number, token: Token) {
    if (index > start) tokens.push({ kind: 'text', value: text.slice(start, index) })
    tokens.push(token)
    start = index + length
  }
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') {
      i++
      continue
    }
    if (text[i] === '\x60') {
      let end = i + 1
      while (text[end] === '\x60') end++
      const tick = text.slice(i, end)
      const close = text.indexOf(tick, end)
      if (close >= 0) {
        append(i, close + tick.length - i, { kind: 'code', value: text.slice(end, close) })
        i = start - 1
      } else i = end - 1
    } else if (text.startsWith('[[', i)) {
      const match = /^\[\[([^[\]\r\n]{1,500})\]\]/.exec(text.slice(i, i + 504))
      if (!match) continue
      const [raw, alias] = match[1].split('|', 2)
      const title = baseName(raw.split('#', 1)[0].trim())
      if (!title) continue
      append(i, match[0].length, { kind: 'link', value: alias?.trim() || title, title })
      i = start - 1
    } else if (text[i] === '#' && (!i || /[\s(（,，、;；:：]/u.test(text[i - 1]))) {
      const match = tagPattern.exec(text.slice(i))
      if (!match || /^#\d+$/.test(match[0])) continue
      append(i, match[0].length, { kind: 'tag', value: match[0].slice(1) })
      i = start - 1
    }
  }
  if (start < text.length) tokens.push({ kind: 'text', value: text.slice(start) })
  return tokens
}

export type Chunk = { kind: 'heading' | 'paragraph' | 'quote' | 'list' | 'code'; text: string; level: number }
export function previewBlocks(markdown: string) {
  const blocks: Chunk[] = []
  let lines: string[] = []
  let fence = ''
  function flush() {
    if (lines.length) blocks.push({ kind: fence ? 'code' : 'paragraph', text: lines.join('\n'), level: 0 })
    lines = []
  }
  for (const line of frontMatter(markdown).body.split(/\r\n?|\n/)) {
    const delimiter = /^\s*(\x60{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (delimiter?.startsWith(fence)) {
        flush()
        fence = ''
      } else lines.push(line)
      continue
    }
    if (delimiter) {
      flush()
      fence = delimiter
      continue
    }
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
