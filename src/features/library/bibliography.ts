import { validBibKey } from './keys'
import type { Citation } from './types'

const valueOf = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '')
export const cleanDoi = (value: string) =>
  value.replace(/^(?:doi\s*:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '').trim()
const yearOf = (value: string) => value.match(/(?:1[5-9]|20|21)\d{2}/)?.[0] ?? ''

// RIS files may repeat author/keyword tags and wrap abstracts on subsequent lines.
function ris(input: string) {
  const results: Citation[] = []
  let fields = new Map<string, string[]>()
  let last = ''
  const finish = () => {
    if (!fields.size) return
    const field = (...keys: string[]) => keys.map((k) => fields.get(k)?.[0]).find(Boolean) ?? ''
    const title = field('TI', 'T1', 'CT')
    const doi = cleanDoi(
      field('DO') ||
        (fields.get('UR') ?? []).find((url) => /^https?:\/\/(?:dx\.)?doi\.org\//i.test(url)) ||
        '',
    )
    results.push({
      title: title || doi,
      authors: (fields.get('AU') ?? fields.get('A1') ?? []).join('; '),
      venue: field('JF', 'JO', 'T2', 'JA', 'J2') || undefined,
      year: yearOf(field('PY', 'Y1', 'DA')),
      doi,
      tags: (fields.get('KW') ?? []).join('，'),
      abstract: field('AB', 'N2'),
    })
    fields = new Map()
    last = ''
  }
  for (const line of input.split(/\r\n?|\n/)) {
    const tag = /^([A-Z0-9]{2})\s+-\s*(.*)$/i.exec(line)
    if (tag) {
      last = tag[1].toUpperCase()
      if (last === 'TY' || last === 'ER') {
        finish()
        continue
      }
      const values = fields.get(last) ?? []
      values.push(tag[2].trim())
      fields.set(last, values)
    } else if (line.trim()) {
      const values = fields.get(last)
      if (values?.length) values[values.length - 1] += ' ' + line.trim()
    }
  }
  finish()
  return results
}

function unescapeBib(value: string) {
  return value
    .replace(/\\(?:textbackslash|textasciitilde|textasciicircum)\{\}/g, (token) =>
      token.startsWith('\\textbackslash') ? '\\' : token.includes('tilde') ? '~' : '^',
    )
    .replace(/\\([{}%$&_#"]|[a-zA-Z]+(?=\{))|[{}]/g, (_, escaped?: string) =>
      escaped?.length === 1 ? escaped : '',
    )
    .replace(/~/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

// Read one balanced BibTeX entry at a time. A field may contain nested braces,
// embedded commas, escaped quotes or a # concatenation.
function bibtex(input: string) {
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
    if (kind !== 'string') {
      const start = i
      while (i < input.length && ![',', close, '@'].includes(input[i])) i++
      if (input[i] !== ',') invalid()
      bibKey = validBibKey(input.slice(start, i).trim())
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
    results.push({
      bibKey,
      title: get('title') || doi,
      authors: get('author') || get('editor'),
      venue: get('journal') || get('booktitle') || get('journaltitle') || undefined,
      year: yearOf(get('year') || get('date')),
      doi,
      tags: get('keywords'),
      abstract: get('abstract'),
    })
  }
  return results
}

export function parseBibliography(raw: string) {
  const input = raw.trim()
  if (input.length > 8 * 1024 * 1024) throw new Error('单次最多导入 8 MiB 书目。')
  const rows = /^TY\s+-/im.test(input) ? ris(input) : bibtex(input)
  if (!rows.some((item) => item.title)) throw new Error('未识别到书目，请检查 RIS 或 BibTeX 内容。')
  if (rows.length > 5000) throw new Error('单次最多导入 5,000 条书目。')
  return rows
}

function plainText(value: unknown) {
  return valueOf(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(
      /&(amp|lt|gt|quot|apos);/g,
      (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name] ?? '',
    )
    .replace(/\s+/g, ' ')
    .trim()
}

// Extract plain text only. Crossref abstracts frequently contain JATS markup.
export function parseCrossref(json: string): Citation[] {
  const result = JSON.parse(json)
  if (!Array.isArray(result?.message?.items)) throw new Error('未能读取 Crossref 的检索结果。')
  return result.message.items.slice(0, 20).map((item: Record<string, unknown>) => {
    const authors = Array.isArray(item.author)
      ? item.author.map(
          (author) =>
            valueOf(author?.name) ||
            [valueOf(author?.given), valueOf(author?.family)].filter(Boolean).join(' '),
        )
      : []
    const date = (item.issued ?? item.published) as { 'date-parts'?: number[][] } | undefined
    const doi = cleanDoi(valueOf(item.DOI))
    const publication = item['container-title']
    return {
      venue: plainText(Array.isArray(publication) ? publication[0] : publication) || undefined,
      title: plainText(Array.isArray(item.title) ? item.title[0] : item.title) || doi,
      authors: authors.filter(Boolean).join('; '),
      year: yearOf(String(date?.['date-parts']?.[0]?.[0] ?? '')),
      doi,
      tags: '',
      abstract: plainText(item.abstract),
    }
  })
}
