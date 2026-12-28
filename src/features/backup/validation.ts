import { validSnapshots } from '../experiments/snapshotData'
import { tabs } from '../workspace/shared'

// Validate known fields used by renderers. Deliberately ignore unknown extension fields.
type Guard = (value: unknown) => boolean
const str: Guard = (x) => typeof x === 'string'
const bool: Guard = (x) => typeof x === 'boolean'
const number: Guard = (x) => typeof x === 'number' && Number.isFinite(x)
const page: Guard = (x) => typeof x === 'number' && Number.isSafeInteger(x) && x > 0
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const list =
  (accept: Guard): Guard =>
  (x) =>
    Array.isArray(x) && x.every(accept)
const shape =
  (fields: Record<string, Guard>, optional: Record<string, Guard> = {}): Guard =>
  (x) =>
    object(x) &&
    Object.entries(fields).every(([k, test]) => test(x[k])) &&
    Object.entries(optional).every(([k, test]) => !(k in x) || test(x[k]))
const strList = list(str)
const tab: Guard = (x) => typeof x === 'string' && (tabs.some((t) => t === x) || /^pdf:[a-f0-9]{64}$/.test(x))
const rect: Guard = (x) =>
  object(x) &&
  [x.x, x.y, x.w, x.h].every(number) &&
  Number(x.x) >= 0 &&
  Number(x.y) >= 0 &&
  Number(x.w) > 0 &&
  Number(x.h) > 0 &&
  Number(x.x) + Number(x.w) <= 1.000001 &&
  Number(x.y) + Number(x.h) <= 1.000001
const anchor = shape(
  { paperId: (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x), page, quote: str },
  { start: number, end: number, rect, textRegion: bool },
)
const cursor = shape({ blockId: str, offset: number })
const viewport = shape({ paperId: str, page, scroll: number, zoom: number }, { spread: bool, focus: anchor })
const review = shape({ submissionId: str }, { commentId: str, query: str, filter: str })
const place = shape(
  { tab },
  {
    runId: str,
    planId: str,
    evidenceFilter: str,
    evidenceQuery: str,
    evidenceView: str,
    focus: anchor,
    returnTo: tab,
    peek: viewport,
    split: viewport,
    page,
    scroll: number,
    zoom: number,
    spread: bool,
    noteId: str,
    noteFilter: str,
    draftId: str,
    cursor,
    review,
    offset: number,
    filter: str,
    libraryTopic: str,
    libraryFilter: str,
  },
)
const history = shape({ back: list(place), forward: list(place) })

const evidence = shape({ kind: str, source: anchor })
const planVersion = shape({ text: str, created: number, sources: list(evidence) })
const plan = shape({
  id: str,
  kind: str,
  done: bool,
  date: str,
  versions: (x) => Array.isArray(x) && x.length > 0 && x.every(planVersion),
})
const screening = shape({ status: str, reason: str })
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
  task: (x: unknown) => x === '精读' || x === '翻译' || x === '复现提纲',
  start: page,
  count: (x: unknown) => page(x) && Number(x) <= 6,
}
const study = shape(studyFields, { language: str })
const record = shape({ ...studyFields, id: str, created: number, text: str }, { language: str, model: str })
const paper: Guard = (x) => {
  if (!paperFields(x) || !object(x)) return false
  if (x.studies === undefined) return true
  if (!Array.isArray(x.studies)) return false
  const ids = new Set<string>()
  for (const row of x.studies) {
    if (!record(row) || row.paperId !== x.id || !row.id || ids.has(row.id) || !row.text.trim()) return false
    ids.add(row.id)
  }
  return true
}
const web = shape({
  id: str,
  title: str,
  authors: str,
  year: str,
  doi: str,
  url: str,
  accessed: str,
  quote: str,
})
const wikiTargets = list(shape({ title: str, noteId: str }))
const noteVersion = shape(
  { id: str, created: number, text: str },
  { label: str, automatic: bool, wikiTargets, ambiguousLinks: strList },
)
const note = shape(
  { modified: number, id: str, text: str },
  { web, source: anchor, fileName: str, wikiTargets, versions: list(noteVersion), ambiguousLinks: strList },
)
const run = shape(
  { created: number },
  {
    source: anchor,
    status: str,
    failure: str,
    retry: bool,
    previousId: str,
    codeSnapshotId: str,
    group: str,
    seed: str,
    sampleCount: number,
    unit: str,
    interpretation: str,
    planId: str,
    reported: str,
    revision: str,
    environment: str,
    dataVersion: str,
    repository: str,
  },
)
const message = shape(
  {},
  {
    source: anchor,
    sessionId: str,
    study,
    model: str,
    provider: (x) => x === 'openai' || x === 'anthropic' || x === 'responses',
    created: number,
    usage: shape({ calls: number }, { input: number, output: number, partial: bool }),
    busy: bool,
    error: str,
    excludeFromHistory: bool,
    tools: strList,
    submissionTarget: shape({
      submissionId: str,
      draftId: str,
      venue: str,
      field: (x) => x === 'abstract' || x === 'letter' || x === 'review',
    }),
    materialLabels: strList,
    materialSources: list(anchor),
    web,
    webChoices: list(web),
    passage: shape(
      {
        draftId: str,
        blockId: str,
        start: number,
        end: number,
        baseline: str,
        action: (x) => x === '润色' || x === '翻译' || x === '续写',
      },
      { applied: bool },
    ),
    proposal: shape({}, { source: anchor }),
  },
)
const block: Guard = (x) =>
  shape(
    { text: str, id: str },
    {
      extraSources: list(anchor),
      matrixCell: shape({ paperId: str, field: (v) => v === 'method' || v === 'dataset' || v === 'result' }),
      web,
      noteId: str,
      source: anchor,
      section: bool,
      runIds: strList,
      runId: str,
      figure: bool,
    },
  )(x) &&
  object(x) &&
  (!x.figure || (object(x.source) && rect(x.source.rect)))
const blocks: Guard = (x) => Array.isArray(x) && x.length > 0 && x.every(block)
const papers = list(
  shape(
    { id: str, title: str, authors: str, year: str, doi: str },
    { bibKey: str, venue: str, url: str, accessed: str },
  ),
)
const runs = list(shape({ id: str, name: str, result: str }, { source: anchor }))
const snapshot = shape({ created: number, blocks }, { papers, runs, memo: str, label: str })
const lastInsert = shape(
  { id: str, text: str, after: str },
  { replaced: block, batch: list(shape({ id: str, text: str })) },
)
const draft = shape(
  { blocks, versions: list(snapshot) },
  {
    modified: number,
    memo: str,
    frozenPapers: papers,
    frozenRuns: runs,
    cursor,
    lastInsert,
    lastRewrite: shape({ before: block, after: block }, { messageId: str, proposalId: str }),
  },
)
const submissionMaterials = shape({ abstract: str, letter: str, review: str })
const submission = shape(
  {
    comments: list(
      shape(
        { resolved: bool },
        {
          runId: str,
          blockId: str,
          recheck: str,
          reviewed: shape({}, { paragraph: str, run: shape({ name: str, result: str }) }),
        },
      ),
    ),
  },
  {
    materials: submissionMaterials,
    sentMaterials: submissionMaterials,
    venueUrl: str,
    submittedPdf: shape({
      id: str,
      size: number,
      created: number,
      origin: (x) => x === 'file' || x === 'compiled',
    }),
    previousId: str,
    round: number,
    checklist: list(shape({ id: str, label: str, done: bool })),
    snapshot,
  },
)

const citation = shape(
  { title: str, authors: str, year: str, doi: str, tags: str, abstract: str },
  { venue: str, bibKey: str },
)
const feed = shape(
  { query: str, records: list(citation), unread: strList },
  {
    failed: bool,
    scope: (x) =>
      typeof x === 'string' && ['all', 'unread', 'abstract', 'metadata', 'full', 'new'].includes(x),
    page: number,
    picked: strList,
  },
)
export const validExtensions = shape(
  {
    papers: list(paper),
    notes: list(note),
    messages: list(message),
    drafts: list(draft),
    runs: list(run),
    submissions: list(submission),
    scrolls: (x) => object(x) && Object.values(x).every(number),
  },
  {
    plans: list(plan),
    codeSnapshots: validSnapshots,
    planId: str,
    evidenceFilter: str,
    evidenceMap: bool,
    evidenceTimeline: bool,
    evidenceQuery: str,
    recent: list(tab),
    pinned: list(tab),
    history,
    peek: viewport,
    split: viewport,
    lastSplit: viewport,
    recentSplits: list(viewport),
    splitPercent: number,
    noteId: str,
    noteFilter: str,
    compareRuns: strList,
    candidates: list(shape({}, { screening, bibKey: str, venue: str, screeningHistory: list(screening) })),
    libraryFilter: str,
    deletedNotes: list(shape({ note, deleted: number, position: number })),
    paperVersions: list(shape({ a: str, b: str })),
    venues: list(
      shape(
        { id: str, name: str },
        {
          kind: (x) => x === 'journal' || x === 'conference',
          followed: bool,
          url: str,
          deadline: str,
          note: str,
        },
      ),
    ),
    removedPapers: list(
      shape({ paper, removed: number, topicIds: strList }, { compared: bool, position: number }),
    ),
    topics: list(shape({ id: str, name: str, entryIds: strList }, { parentId: str })),
    libraryTopic: str,
    libraryCollapsed: strList,
    librarySort: (x) => ['default', 'title', 'year-desc', 'year-asc', 'author'].includes(String(x)),
    assistantDraft: str,
    assistantHistory: bool,
    assistantMemories: list(shape({ id: str, text: str, updated: number })),
    discoveryFeeds: list(feed),
    activeSearch: str,
    savedSearches: list(shape({ query: str, seen: strList }, { checked: number })),
    promptTemplates: list(shape({ id: str, name: str, text: str }, { locked: bool, disabled: bool })),
    comparisonIds: strList,
    review,
    focus: anchor,
    returnTo: tab,
  },
)
