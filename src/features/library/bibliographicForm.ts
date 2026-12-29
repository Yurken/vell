import type { Reference } from '../../shared/model'
import { cleanDoi } from './bibliography'

export function bibliographyForm({ title, authors, year, doi, venue, bibKey }: Omit<Reference, 'id'>) {
  return { title, authors, year, doi, venue: venue ?? '', bibKey: bibKey ?? '' }
}
export type BibliographicForm = ReturnType<typeof bibliographyForm>
export function bibliographyValue(form: BibliographicForm) {
  return {
    title: form.title.trim(),
    authors: form.authors.trim(),
    year: form.year.trim(),
    doi: cleanDoi(form.doi.trim()),
    venue: form.venue.trim() || undefined,
    bibKey: form.bibKey.trim() || undefined,
  }
}
