import { newBlock, type Block, type Reference } from '../../shared/model'
import { legacyKeys, type LegacyPapers } from './legacyBibliography'
import type { Row } from './legacyShared'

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

type Token = { type: 'title' | 'cite' | 'start' | 'end'; start: number; end: number; value: string }
function tokens(raw: string) {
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
    if (word === '\\begin' || word === '\\end') {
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

export function legacyBody(row: Row, library: LegacyPapers) {
  const raw = row.main_tex || ''
  if (!raw.trim() || raw.length > 2 * 1024 * 1024) return
  let lines = 0
  for (let i = 0; i < raw.length; i++) if (raw[i] === '\n' && ++lines > 24000) return
  const items = tokens(raw)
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
