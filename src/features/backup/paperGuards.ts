import { type Guard, rect, str, bool, number, page, object, list, shape, anchor } from './guards'
import { validBib } from '../library/bibMetadata'
import { validTranslations } from '../reader/lineTranslations'
import { maxStudyPages, tasks } from '../reader/study'
export const screening = shape({ status: str, reason: str })
const cell = shape(
  { modified: number, checked: bool },
  {
    selected: bool,
    paragraph: str,
    noteId: str,
    history: list(
      shape(
        { text: str },
        { noteId: str, selected: bool, source: anchor, modified: number, checked: bool, paragraph: str },
      ),
    ),
  },
)
const matrix = (guard: Guard) => shape({}, { method: guard, dataset: guard, result: guard })
const paperFields = shape(
  { page },
  {
    abstract: str,
    bibKey: str,
    bib: validBib,
    venue: str,
    screeningHistory: list(screening),
    spread: bool,
    remarkSide: (x) => x === 'left' || x === 'right',
    annotations: list(
      shape(
        { id: str, source: anchor, note: str },
        {
          kind: (x) =>
            typeof x === 'string' && ['highlight', 'underline', 'strike', 'rectangle', 'ellipse'].includes(x),
          color: (x) => typeof x === 'string' && ['amber', 'green', 'blue', 'rose', 'purple'].includes(x),
        },
      ),
    ),
    screening,
    checks: matrix(cell),
    evidence: matrix(anchor),
  },
)
const studyFields = {
  paperId: (x: unknown) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x),
  task: (x: unknown) => tasks.some((task) => x === task),
  start: page,
  count: (x: unknown) => page(x) && Number(x) <= maxStudyPages,
}
export const study = shape(studyFields, { language: str })
const figure = shape({
  data: (x) => typeof x === 'string' && x.length <= 650000,
  rect,
  origin: (x) => x === 'import' || x === 'image' || x === 'page',
})
const record = shape(
  { ...studyFields, id: str, created: number, text: str },
  { language: str, model: str, figure },
)
export const paper: Guard = (x) => {
  if (!paperFields(x) || !object(x) || !validTranslations(x)) return false
  if (x.studies === undefined) return true
  if (!Array.isArray(x.studies)) return false
  const ids = new Set<string>()
  for (const row of x.studies) {
    if (!record(row) || row.paperId !== x.id || !row.id || ids.has(row.id) || !row.text.trim()) return false
    ids.add(row.id)
  }
  return true
}
