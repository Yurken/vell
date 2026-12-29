import { bibMetadata } from './bibMetadata'
import { cleanDoi, plainText, yearOf } from './citationText'
import { validBibKey } from './keys'
import type { Citation } from './types'

type Row = Record<string, unknown>
const object = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
function text(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value !== 'string') return ''
  if (value.length > 200_000) throw Error('单个书目字段过长。')
  return plainText(value)
}

const types = new Map(
  Object.entries({
    'article-journal': 'article',
    'article-magazine': 'article',
    'article-newspaper': 'article',
    article: 'article',
    'paper-conference': 'inproceedings',
    book: 'book',
    chapter: 'incollection',
    collection: 'collection',
    'entry-dictionary': 'inreference',
    'entry-encyclopedia': 'inreference',
    entry: 'inreference',
    dataset: 'dataset',
    software: 'software',
    report: 'techreport',
    thesis: 'thesis',
    manuscript: 'unpublished',
    patent: 'patent',
    webpage: 'online',
    post: 'online',
    'post-weblog': 'online',
    standard: 'standard',
    'review-book': 'review',
    review: 'review',
    periodical: 'periodical',
    document: 'misc',
    pamphlet: 'booklet',
    legal_case: 'jurisdiction',
    legislation: 'legislation',
    map: 'misc',
    graphic: 'image',
    figure: 'image',
    interview: 'misc',
    broadcast: 'misc',
    speech: 'misc',
    song: 'music',
    motion_picture: 'movie',
    personal_communication: 'misc',
    'entry-legal': 'legal',
    event: 'misc',
    bill: 'misc',
    regulation: 'misc',
    treaty: 'misc',
    classic: 'book',
  }),
)
function people(value: unknown) {
  if (!Array.isArray(value)) return ''
  return value
    .filter(object)
    .map((person) => {
      const family = [text(person['non-dropping-particle']), text(person.family)].filter(Boolean).join(' ')
      const given = [text(person.given), text(person['dropping-particle'])].filter(Boolean).join(' ')
      return text(person.literal) || [family, text(person.suffix), given].filter(Boolean).join(', ')
    })
    .filter(Boolean)
    .join(' and ')
}
function date(value: unknown) {
  if (!object(value)) return yearOf(text(value))
  const parts = value['date-parts']
  const first = Array.isArray(parts) && Array.isArray(parts[0]) ? parts[0] : []
  const year = yearOf(text(first[0]) || text(value.literal) || text(value.raw))
  const month = Number(text(first[1])),
    day = Number(text(first[2]))
  if (!year || !Number.isInteger(month) || month < 1 || month > 12) return year
  const start = year + '-' + String(month).padStart(2, '0')
  if (!Number.isInteger(day) || day < 1 || day > new Date(Date.UTC(+year, month, 0)).getUTCDate())
    return start
  return start + '-' + String(day).padStart(2, '0')
}
const mapped = {
  volume: 'volume',
  number: 'number',
  page: 'pages',
  'number-of-pages': 'pagetotal',
  edition: 'edition',
  ISBN: 'isbn',
  ISSN: 'issn',
  'publisher-place': 'address',
  'collection-title': 'series',
  'collection-number': 'seriesnumber',
  'event-title': 'eventtitle',
  'event-place': 'venue',
  URL: 'url',
  language: 'language',
  version: 'version',
  'container-title-short': 'shortjournal',
  'title-short': 'shorttitle',
  'chapter-number': 'chapter',
}

function record(raw: unknown, index: number): Citation {
  const type = object(raw) ? types.get(text(raw.type)) : undefined
  if (!object(raw) || !type) throw Error('第 ' + (index + 1) + ' 条不是有效的 CSL JSON 书目。')
  const doi = cleanDoi(text(raw.DOI))
  const title = text(raw.title) || doi
  if (!title) throw Error('第 ' + (index + 1) + ' 条 CSL JSON 书目缺少标题或 DOI。')
  const venue = text(raw['container-title'])
  const issued = date(raw.issued)
  const editor = people(raw.editor),
    author = people(raw.author)
  const fields = new Map<string, string>()
  for (const [key, target] of Object.entries(mapped)) fields.set(target, text(raw[key]))
  fields.set('editor', editor)
  fields.set('translator', people(raw.translator))
  fields.set('number', text(raw.issue) || text(raw.number))
  if (issued.length > 4) fields.set('date', issued)
  fields.set('urldate', date(raw.accessed))
  fields.set('eventdate', date(raw['event-date']))
  fields.set(
    type === 'techreport' ? 'institution' : type === 'thesis' ? 'school' : 'publisher',
    text(raw.publisher),
  )
  if (type === 'thesis' || type === 'techreport') fields.set('type', text(raw.genre))
  if (venue) fields.set(type === 'article' ? 'journal' : 'booktitle', venue)
  const id = text(raw.id)
  return {
    bibKey:
      validBibKey(text(raw['citation-key']) || text(raw.citationKey)) ??
      (/[a-z]/i.test(id) ? validBibKey(id) : undefined),
    bib: bibMetadata(type, fields),
    title,
    doi,
    venue: venue || undefined,
    year: yearOf(issued),
    authors: author || editor,
    abstract: text(raw.abstract),
    tags: text(raw.keyword),
  }
}

// A Zotero export is data only. Never interpret an attachment or an item ID as
// a file request, or copy unrelated JSON properties into a project.
export function cslJson(input: string): Citation[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(input)
  } catch {
    throw Error('CSL JSON 格式不完整，请检查括号和引号。')
  }
  const items = Array.isArray(parsed) ? parsed : [parsed]
  if (items.length > 5000) throw Error('单次最多导入 5,000 条书目。')
  if (!items.length) throw Error('CSL JSON 中没有书目。')
  return items.map(record)
}
