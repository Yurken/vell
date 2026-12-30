import { newDraft, newBlock, type Project, type TexDocument, type TexProject } from '../../shared/model'
import { texManuscript } from './importTex'
import { renameSource, type SourceBlock } from './sourceDocument'

export interface ImportPreview {
  title?: string
  blocks: SourceBlock[]
  tex?: TexDocument
  texProject?: TexProject
  warnings: string[]
}

export function textManuscript(raw: string, markdown: boolean): ImportPreview {
  if (raw.includes('\0')) throw Error('请使用 UTF-8 编码的纯文本文件。')
  const lines = raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
  const out: ImportPreview = { blocks: [], warnings: [] }
  let buffer: string[] = [],
    fence = ''
  function flush() {
    const text = buffer.join('\n').trimEnd()
    if (text.trim()) out.blocks.push({ text })
    buffer = []
  }
  for (const line of lines) {
    const quote = markdown && line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1]
    if (fence || quote) {
      buffer.push(line)
      if (!fence && quote) fence = quote
      else if (quote && quote.startsWith(fence) && line.trim() === quote) fence = ''
      continue
    }
    const heading = markdown && line.match(/^ {0,3}(#{1,6})\s+(.+)$/)
    if (heading && heading[2].trim()) {
      flush()
      const text = heading[2].replace(/\s+#+\s*$/, '').trim()
      if (heading[1] === '#' && !out.title && !out.blocks.length) out.title = text
      else out.blocks.push({ section: true, text })
    } else if (line.trim()) buffer.push(line)
    else flush()
  }
  flush()
  if (markdown && /!\[|\\(?:cite|includegraphics)\b|\[@/.test(raw))
    out.warnings.push('图片路径与引文标记保留为文字，请在文稿中核对。')
  return out
}

export function readText(bytes: Uint8Array, format: 'tex' | 'text') {
  let raw: string
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw Error('文字编码无法识别，请将文件另存为 UTF-8。')
  }
  return format === 'tex' ? texManuscript(raw) : textManuscript(raw, false)
}

export function importedDraft(data: ImportPreview, title: string) {
  const draft = newDraft(title.trim())
  if (data.texProject) draft.texProject = structuredClone(data.texProject)
  draft.blocks = data.blocks.map((b) => ({ ...newBlock(b.text, !!b.section), ...b }))
  if (data.tex) {
    draft.tex = { ...data.tex }
    if (data.title && data.title !== draft.title) renameSource(draft, draft.title)
  }
  draft.cursor = { blockId: draft.blocks[0].id, offset: 0 }
  return draft
}

export function addManuscript(p: Project, data: ImportPreview, title: string) {
  if (!title.trim() || !data.blocks.length || data.blocks.length > 3000) return false
  const draft = importedDraft(data, title)
  p.drafts.push(draft)
  p.draftId = draft.id
  return true
}
