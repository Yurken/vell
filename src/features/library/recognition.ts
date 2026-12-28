export const fieldNames = {
  title: '标题',
  authors: '作者',
  venue: '期刊或会议',
  year: '年份',
  doi: 'DOI',
  tags: '标签',
}
export type Recognized = keyof typeof fieldNames
export type Proposal = { key: Recognized; value: string; from: 'PDF 元数据' | '第 1 页' }
export type Updates = Partial<Record<Recognized, string>>

function clean(value: unknown): string {
  if (Array.isArray(value)) return value.map(clean).filter(Boolean).join('; ')
  if (typeof value !== 'string') return ''
  const text = value.replace(/\s+/gu, ' ').trim()
  return /^(untitled|anonymous|unknown|none|未命名|无标题)$/i.test(text) ? '' : text
}

function dois(text: string) {
  const matches = text.normalize('NFKC').match(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/gi) ?? []
  return matches
    .map((raw) => {
      let doi = raw.replace(/[.;:]+$/, '')
      const opens = doi.split('(').length
      let closes = doi.split(')').length
      while (doi.endsWith(')') && closes > opens) {
        doi = doi.slice(0, -1)
        closes--
      }
      return doi
    })
    .filter((doi) => !doi.endsWith('/') && doi.length <= 255)
}

export function recognize(info: unknown, xmp: unknown, firstPage: string) {
  const metadata = new Map<string, string>()
  function collect(source: unknown) {
    if (!source || typeof source !== 'object') return
    for (const [key, value] of Object.entries(source)) {
      const text = clean(value)
      if (text) metadata.set(key.toLowerCase(), text)
    }
  }
  collect(info)
  collect((info as { Custom?: unknown } | undefined)?.Custom)
  collect(xmp)
  const read = (...keys: string[]) => keys.map((k) => metadata.get(k)).find(Boolean) ?? ''
  const suggestions: Proposal[] = []
  function add(key: Recognized, value: string) {
    if (value) suggestions.push({ key, value, from: 'PDF 元数据' })
  }
  add('title', read('dc:title', 'title'))
  add('authors', read('dc:creator', 'author', 'authors'))
  add('venue', read('prism:publicationname', 'journal', 'booktitle', 'citation_journal_title', 'venue'))
  const date = read('prism:publicationdate', 'publicationdate', 'year', 'dc:date')
  add('year', date.match(/(?:1[5-9]|20|21)\d{2}/)?.[0] ?? '')
  add('tags', read('pdf:keywords', 'keywords', 'dc:subject'))
  const keys = new Set<string>()
  function addDoi(text: string, from: Proposal['from']) {
    for (const value of dois(text)) {
      const key = value.toLowerCase()
      if (keys.has(key)) continue
      keys.add(key)
      suggestions.push({ key: 'doi', value, from })
    }
  }
  addDoi(
    ['prism:doi', 'doi', 'dc:identifier', 'doiurl', 'subject', 'citation_doi']
      .map((key) => read(key))
      .join(' '),
    'PDF 元数据',
  )
  addDoi(firstPage, '第 1 页')
  return suggestions
}
