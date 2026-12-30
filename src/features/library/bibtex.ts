import { validBibKey } from './keys'
import type { Citation } from './types'

import { cleanDoi, yearOf } from './citationText'
import { bibMetadata } from './bibMetadata'

function unescapeBib(value: string) {
  return value
    .replace(
      /\\(textbackslash|textasciitilde|textasciicircum)\{\}|\\([{}%$&_#"]|[a-zA-Z]+(?=\{))|[{}~]/g,
      (token, literal?: string, escaped?: string) => {
        if (literal) return literal === 'textbackslash' ? '\\' : literal === 'textasciitilde' ? '~' : '^'
        return escaped?.length === 1 ? escaped : token === '~' ? ' ' : ''
      },
    )
    .trim()
    .replace(/\s+/g, ' ')
}

// Read one balanced BibTeX entry at a time. A field may contain nested braces,
// embedded commas, escaped quotes or a # concatenation.
export function bibtex(input: string, entry?: (at: number, key: string) => void) {
  const results: Citation[] = []
  const macros = new Map<string, string>()
  const header = /@([a-z]+)\s*([({])/gi
  let i = 0,
    expanded = 0
  const skip = () => {
    while (i < input.length) {
      if (/\s/.test(input[i])) i++
      else if (input[i] === '%') {
        const eol = input.indexOf('\n', i)
        i = eol < 0 ? input.length : eol + 1
      } else break
    }
  }
  const invalid = (): never => {
    throw new Error('第 ' + (results.length + 1) + ' 条 BibTeX 格式不完整，请检查括号和引号。')
  }
  function balanced(open: string, close: string) {
    const start = ++i
    let depth = 0
    while (i < input.length) {
      const char = input[i++]
      if (char === '\\') {
        i++
        continue
      }
      if (char === close && !depth) return input.slice(start, i - 1)
      if (char === (open === '(' ? '(' : '{')) depth++
      if (char === (open === '(' ? ')' : '}') && depth) depth--
    }
    return invalid()
  }
  let match
  while ((match = header.exec(input))) {
    const kind = match[1].toLowerCase()
    const open = match[2],
      close = open === '(' ? ')' : '}'
    i = header.lastIndex - 1
    if (kind === 'comment' || kind === 'preamble') {
      balanced(open, close)
      header.lastIndex = i
      continue
    }
    i++
    let bibKey: string | undefined
    let rawKey = ''
    if (kind !== 'string') {
      const start = i
      while (i < input.length && ![',', close, '@'].includes(input[i])) i++
      if (input[i] !== ',') invalid()
      rawKey = input.slice(start, i).trim()
      bibKey = validBibKey(rawKey)
      i++
    }
    const fields = new Map<string, string>()
    skip()
    while (i < input.length && input[i] !== close) {
      const start = i
      while (i < input.length && /[\w.-]/.test(input[i])) i++
      const key = input.slice(start, i).toLowerCase()
      skip()
      if (!key || input[i++] !== '=') invalid()
      let value = ''
      do {
        skip()
        if (input[i] === '{') value += balanced('{', '}')
        else if (input[i] === '"') value += balanced('"', '"')
        else {
          const at = i
          while (i < input.length && !/[\s#,})]/.test(input[i])) i++
          if (i === at) invalid()
          const token = input.slice(at, i)
          value += macros.get(token.toLowerCase()) ?? token
        }
        if (value.length > 200_000) throw new Error('单个书目字段过长。')
        skip()
        if (input[i] !== '#') break
        i++
      } while (i < input.length)
      expanded += value.length
      if (expanded > 16 * 1024 * 1024) throw new Error('书目展开后过大，请拆分导入。')
      fields.set(key, kind === 'string' ? value : unescapeBib(value))
      if (input[i] === ',') i++
      else if (input[i] !== close) invalid()
      skip()
    }
    if (input[i] !== close) invalid()
    header.lastIndex = ++i
    if (kind === 'string') {
      fields.forEach((value, key) => macros.set(key, value))
      continue
    }
    const get = (key: string) => fields.get(key) ?? ''
    const doi = cleanDoi(get('doi'))
    entry?.(match.index, rawKey)
    results.push({
      bibKey,
      bib: bibMetadata(kind, fields),
      title: get('title') || doi,
      authors: get('author') || get('editor'),
      venue: get('journal') || get('booktitle') || get('journaltitle') || get('howpublished') || undefined,
      year: yearOf(get('year') || get('date')),
      doi,
      tags: get('keywords'),
      abstract: get('abstract'),
    })
  }
  return results
}
