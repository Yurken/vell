import type { Project } from '../../shared/model'

// The offsets within an excerpt are relative to the note. Only the original
// Source carries the PDF page coordinates, including a possible region.
export function notePdfSource(
  p: Pick<Project, 'notes'> & Partial<Pick<Project, 'papers'>>,
  noteId: string,
  premiseNumber?: number,
) {
  const note = p.notes.find((item) => item.id === noteId)
  if (!note) return
  const source = premiseNumber === undefined ? note.source : note.premises?.[premiseNumber - 1]?.source
  if (!source || !Number.isSafeInteger(source.page) || source.page < 1 || !source.quote.trim()) return
  const paper = p.papers?.find((item) => item.id === source.paperId)
  if (paper) return { source, paper, note }
}
