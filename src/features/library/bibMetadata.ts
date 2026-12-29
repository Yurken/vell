import type { Reference } from '../../shared/model'
import { publicAddress } from '../web/address'
import { validBibKey } from './keys'
import type { BibMetadata } from './types'

// Only public bibliographic data can travel with a draft. A record can also
// contain file paths, private notes, tags and executable TeX; never keep a
// catch-all object or the raw BibTeX source on the reference.
const kinds = new Set(
  (
    'article book booklet conference inbook incollection inproceedings manual mastersthesis misc phdthesis ' +
    'proceedings techreport unpublished collection mvbook mvcollection mvproceedings reference mvreference ' +
    'inreference online patent periodical report thesis software dataset electronic www standard ' +
    'bookinbook suppbook suppcollection suppperiodical review artwork audio commentary ' +
    'image jurisdiction legislation legal letter movie music performance video'
  ).split(' '),
)
const extra = new Set(
  (
    'journal booktitle journaltitle howpublished publisher series seriesnumber volume number issue pages pagetotal ' +
    'chapter edition organization school institution address location month date day isbn issn isrn eid ' +
    'editor translator editora editorb editorc editortype bookauthor shortauthor shorteditor ' +
    'language langid type eprint eprinttype archiveprefix eprintclass primaryclass url urldate ' +
    'eventtitle eventdate venue maintitle mainsubtitle booksubtitle subtitle titleaddon booktitleaddon ' +
    'journalsubtitle shortjournal shorttitle volumes part issuetitle issuesubtitle pagination bookpagination ' +
    'origdate origlanguage origlocation origpublisher origtitle version pubstate rights crossref'
  ).split(' '),
)

function safeField(key: string, value: string) {
  if (!extra.has(key) || !value || value.length > 200_000 || /\p{Cc}/u.test(value)) return ''
  if (key === 'url') return publicAddress(value)
  if (key === 'crossref') return validBibKey(value) ?? ''
  if (/^(?:file:|[a-z]:[\\/]|\\\\|\/|~[\\/]|\.\.?[\\/])/i.test(value)) return ''
  if (/\bfile:\/\/|[a-z]:[\\/]|\\\\|\/(?:Users|home|private|tmp|Volumes|var)\//i.test(value)) return ''
  return value
}

export function bibMetadata(type: string, entries: Iterable<[string, string]>): BibMetadata {
  const fields: Record<string, string> = {}
  for (const [key, raw] of entries) {
    const value = safeField(key, raw.trim())
    if (value) fields[key] = value
  }
  return { type: kinds.has(type) ? type : 'misc', fields }
}

export function validBib(value: unknown): value is BibMetadata {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2) return false
  const { type, fields } = value as BibMetadata
  if (!kinds.has(type) || !fields || typeof fields !== 'object' || Array.isArray(fields)) return false
  return Object.entries(fields).every(
    ([key, text]) => typeof text === 'string' && !!text && safeField(key, text.trim()) === text,
  )
}

export function copyBib(bib?: BibMetadata): BibMetadata | undefined {
  return validBib(bib) ? { type: bib.type, fields: { ...bib.fields } } : undefined
}

export function sameBib(a?: BibMetadata, b?: BibMetadata) {
  if (a === b) return true
  if (!a || !b || a.type !== b.type) return false
  return (
    Object.keys(a.fields).length === Object.keys(b.fields).length &&
    Object.entries(a.fields).every(([key, value]) => b.fields[key] === value)
  )
}

function venueField({ type, fields }: BibMetadata) {
  const prior = ['journal', 'booktitle', 'journaltitle', 'howpublished'].find((key) => fields[key])
  if (prior) return prior
  if (type === 'article') return 'journal'
  return ['conference', 'inproceedings', 'incollection', 'inbook'].includes(type)
    ? 'booktitle'
    : 'howpublished'
}

// The six editable fields always take precedence over the imported metadata.
export function formatBib(ref: Reference, key: string, escape: (s: string) => string) {
  const meta = copyBib(ref.bib) ?? { type: 'misc', fields: {} }
  const fields: Record<string, string> = { title: ref.title, ...meta.fields }
  if (!fields.editor || fields.editor !== ref.authors) fields.author = ref.authors
  fields[venueField(meta)] = ref.venue ?? ''
  fields.year = ref.year
  if (fields.date && (!ref.year || !fields.date.startsWith(ref.year))) delete fields.date
  fields.doi = ref.doi
  if (ref.url) fields.url = ref.url
  if (ref.accessed) fields.urldate = ref.accessed
  const body = Object.entries(fields)
    .filter(([, v]) => v.trim())
    .map(([k, v]) => '  ' + k + ' = {' + escape(v) + '}')
    .join(',\n')
  return '@' + meta.type + '{' + key + ',\n' + body + '\n}'
}
