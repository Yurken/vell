import { newBlock, type Block, type Reference } from '../../shared/model'
import { legacyKeys, type LegacyPapers } from './legacyBibliography'
import type { Row } from './legacyShared'

import { texTokens } from '../writing/texTokens'

export function legacyBody(row: Row, library: LegacyPapers) {
  const raw = row.main_tex || ''
  if (!raw.trim() || raw.length > 2 * 1024 * 1024) return
  let lines = 0
  for (let i = 0; i < raw.length; i++) if (raw[i] === '\n' && ++lines > 24000) return
  const items = texTokens(raw)
  if (!items?.length) return
  const begin = items.find((t) => t.type === 'start')
  const end = items.find((t) => t.type === 'end')?.start ?? raw.length
  if (begin && (begin.end >= end || end === raw.length)) return
  let keys: ReturnType<typeof legacyKeys> = new Map()
  try {
    keys = legacyKeys(row.bibtex || '', library)
  } catch {
    // Malformed .bib entries must not stop a project from being recovered.
  }
  const blocks: Block[] = []
  const refs = new Map<string, Reference>()
  const used = new Set<string>()
  let text = '',
    sections = 0,
    links = 0,
    unresolved = 0
  const flush = () => {
    if (text.trim() || used.size) {
      const block = newBlock(text.trim())
      if (used.size) block.referenceIds = [...used]
      blocks.push(block)
    }
    text = ''
    used.clear()
  }
  const append = (chunk: string) => {
    const paragraphs = chunk.split(/\r?\n[ \t]*\r?\n/)
    for (let i = 0; i < paragraphs.length; i++) {
      if (i) flush()
      if (blocks.length >= 3000) return
      text += paragraphs[i]
    }
  }
  let pos = begin?.end ?? 0
  for (const item of items) {
    if (item.start < pos || item.start >= end) continue
    if (blocks.length >= 3000) return
    if (item.type === 'title') {
      append(raw.slice(pos, item.start))
      flush()
      blocks.push(newBlock(item.value.trim(), true))
      sections++
    } else if (item.type === 'cite') {
      const matches = item.value.split(',').map((key) => keys.get(key.trim()))
      if (!matches.every((ref) => ref !== undefined)) {
        unresolved++
        continue
      }
      append(raw.slice(pos, item.start))
      for (const ref of matches) {
        refs.set(ref.id, ref)
        used.add(ref.id)
        links++
      }
    } else continue
    pos = item.end
  }
  append(raw.slice(pos, end))
  flush()
  if (blocks.length >= 3000 || !blocks.length) return
  return { blocks, refs: [...refs.values()], sections, links, unresolved }
}
