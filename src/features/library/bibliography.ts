import type { Citation } from './types'
import { bibtex } from './bibtex'
import { cslJson } from './cslJson'
import { cleanDoi, plainText, valueOf, yearOf } from './citationText'
export { cleanDoi } from './citationText'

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

export function parseBibliography(raw: string, jsonOnly = false) {
  const input = raw.trim()
  if (input.length > 8 * 1024 * 1024) throw new Error('单次最多导入 8 MiB 书目。')
  const rows =
    jsonOnly || input.startsWith('[') || input.startsWith('{')
      ? cslJson(input)
      : /^TY\s+-/im.test(input)
        ? ris(input)
        : bibtex(input)
  if (!rows.some((item) => item.title)) throw new Error('未识别到书目，请检查 RIS、BibTeX 或 CSL JSON 内容。')
  if (rows.length > 5000) throw new Error('单次最多导入 5,000 条书目。')
  return rows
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
