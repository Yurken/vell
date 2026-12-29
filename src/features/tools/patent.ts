import type { Project } from '../../shared/model'

// Accept only standalone publication identifiers and specific Google Patents
// records. Never turn a search URL (which loses its query) into a citation.
const publication = /^[a-z]{2}\d{3,16}(?:[a-z]\d{0,2})?$/i

export function patentRecord(input: string) {
  const raw = input.trim()
  const address =
    /^https:\/\/patents\.google\.com\/patent\/([a-z0-9]+)(?:\/([a-z]{2}))?\/?(?:[?#].*)?$/i.exec(raw)
  const id = (address ? address[1] : raw.replace(/[ -]/g, '')).toUpperCase()
  if (!publication.test(id)) return
  return {
    id,
    url: 'https://patents.google.com/patent/' + id + (address?.[2] ? '/' + address[2].toLowerCase() : ''),
  }
}

export function relatedPatents(p: Project, id: string) {
  return p.notes.filter((note) => note.web?.url && patentRecord(note.web.url)?.id === id)
}
export const looksLikeAddress = (text: string) =>
  /^(?:[a-z][\w+.-]*:|\/\/|www\.|patents\.google\.)/i.test(text.trim())
