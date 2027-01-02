import {
  type Guard,
  assistantMemories,
  str,
  noteFields,
  validNotePremises,
  bool,
  number,
  page,
  object,
  list,
  shape,
  strList,
  tab,
  rect,
  anchor,
  cursor,
} from './guards'
import { annotationLink } from './annotationGuard'
import { mindFields, mindPosition } from './mindMapGuard'
import { plotFields, plotId } from './plotGuard'
import { validVisuals } from '../assistant/visualProposal'
import { validBib } from '../library/bibMetadata'
import { isLibraryPageSize } from '../library/pagination'
import { screening, study, paper } from './paperGuards'
import { validAttachment } from './inventory'
import { validSnapshots } from '../experiments/snapshotData'
import { validMetricBlock, validMetricSummary } from '../experiments/metricValidation'
import { validTaskFields } from './taskFields'
import { validImageBlock } from '../writing/figureRules'
import { validTexProject } from '../writing/texFiles'

const viewport = shape({ paperId: str, page, scroll: number, zoom: number }, { spread: bool, focus: anchor })
const review = shape({ submissionId: str }, { commentId: str, query: str, filter: str })
const libraryPage = shape({}, { papers: str, matrix: str, left: number, size: isLibraryPageSize })
const librarySort: Guard = (x) => ['default', 'title', 'year-desc', 'year-asc', 'author'].includes(String(x))
const noteView = shape(
  { id: str, modified: number, start: number, end: number, top: number },
  { backward: bool, previewTop: number, listTop: number },
)
const place = shape(
  { tab },
  {
    runId: str,
    planId: str,
    ...mindPosition,
    plotId,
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
    libraryPage,
    librarySort,
  },
)
const history = shape({ back: list(place), forward: list(place) })

const evidence = shape({ kind: str, source: anchor })
const planVersion = shape({ text: str, created: number, sources: list(evidence) })
const plan = shape(
  {
    id: str,
    kind: str,
    done: bool,
    date: str,
    versions: (x) => Array.isArray(x) && x.length > 0 && x.every(planVersion),
  },
  { completedAt: number },
)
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
  { annotation: annotationLink, label: str, automatic: bool, wikiTargets, ambiguousLinks: strList },
)
const noteRecord = shape(
  { modified: number, id: str, text: str },
  {
    ...noteFields,
    annotation: annotationLink,
    web,
    source: anchor,
    fileName: str,
    wikiTargets,
    versions: list(noteVersion),
    ambiguousLinks: strList,
  },
)
const note: Guard = (value) => noteRecord(value) && validNotePremises(value)
const run = shape(
  { created: number },
  {
    attachments: list(validAttachment),
    outcome: bool,
    expected: str,
    fromStudy: shape({ id: str, paperId: str, page }),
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
const runChoice = shape({
  id: (x) => typeof x === 'string' && !!x,
  baseline: (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x),
})
const message = shape(
  {},
  {
    source: anchor,
    sessionId: str,
    matrix: bool,
    study,
    model: str,
    provider: (x) => x === 'openai' || x === 'anthropic' || x === 'responses' || x === 'codex',
    created: number,
    usage: shape({ calls: number }, { input: number, output: number, partial: bool }),
    busy: bool,
    error: str,
    unsent: bool,
    excludeFromHistory: bool,
    visuals: validVisuals,
    tools: strList,
    replyTarget: shape(
      { submissionId: str, draftId: str, commentId: str, round: page, baseline: str },
      { applied: bool },
    ),
    submissionTarget: shape({
      submissionId: str,
      draftId: str,
      venue: str,
      field: (x) => x === 'abstract' || x === 'letter' || x === 'review',
    }),
    materialLabels: strList,
    materialSources: list(anchor),
    matrixRetry: list(anchor),
    runChoices: (x) =>
      Array.isArray(x) && x.every(runChoice) && new Set(x.map((c) => c.id)).size === x.length,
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
      tex: shape({ before: str, after: str }),
      image: validAttachment,
      embedded: (v) => v === true,
      referenceIds: (v) =>
        Array.isArray(v) &&
        v.length > 0 &&
        v.every((id) => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)) &&
        new Set(v).size === v.length,
      annotation: annotationLink,
      noteAt: number,
      extraSources: list(anchor),
      matrixCell: shape({ paperId: str, field: (v) => v === 'method' || v === 'dataset' || v === 'result' }),
      surveyText: str,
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
  (!('metricSummary' in x) || validMetricBlock(x)) &&
  (x.image || x.embedded ? validImageBlock(x) : !x.figure || (object(x.source) && rect(x.source.rect)))
const blocks: Guard = (x) => Array.isArray(x) && x.length > 0 && x.every(block)
const papers = list(
  shape(
    { id: str, title: str, authors: str, year: str, doi: str },
    { bibKey: str, venue: str, bib: validBib, url: str, accessed: str },
  ),
)
const runs = list(shape({ id: str, name: str, result: str }, { source: anchor }))
const tex = shape({ head: str, tail: str })
const snapshot = shape(
  { created: number, blocks },
  { papers, runs, memo: str, label: str, tex, texProject: validTexProject },
)
const lastInsert = shape(
  { id: str, text: str, after: str },
  { replaced: block, batch: list(shape({ id: str, text: str })) },
)
const draft = shape(
  { blocks, versions: list(snapshot) },
  {
    tex,
    texProject: validTexProject,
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
const historyId: Guard = (x) => typeof x === 'string' && !!x.trim()
const historicalDecision = shape({ id: historyId, verdict: str, receivedAt: str }, { rawRound: str })
const historicalComment = shape(
  { id: historyId, reviewer: str, text: str, reply: str, resolved: bool },
  { rawRound: str },
)
const historicalRound = shape(
  { decisions: list(historicalDecision), comments: list(historicalComment) },
  { number: page },
)
const historicalReviews: Guard = (x) => {
  if (!Array.isArray(x) || !x.every(historicalRound)) return false
  const rounds = new Set<number | undefined>()
  const ids = new Set<string>()
  for (const round of x) {
    if (rounds.has(round.number) || !(round.decisions.length || round.comments.length)) return false
    rounds.add(round.number)
    for (const item of [...round.decisions, ...round.comments]) {
      if (ids.has(item.id) || (round.number && item.rawRound !== undefined)) return false
      ids.add(item.id)
    }
  }
  return true
}
const submission = shape(
  {
    comments: list(
      shape(
        { resolved: bool },
        {
          originSubmissionId: str,
          historicalCommentId: historyId,
          runId: str,
          blockId: str,
          recheck: str,
          reviewed: shape(
            {},
            { paragraph: str, run: shape({ name: str, result: str }), metricSummary: validMetricSummary },
          ),
        },
      ),
    ),
  },
  {
    historicalReviews,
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
  { venue: str, bibKey: str, bib: validBib },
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
    messages: list((m) => message(m) && validTaskFields(m)),
    drafts: list(draft),
    runs: list(run),
    submissions: list(submission),
    scrolls: (x) => object(x) && Object.values(x).every(number),
  },
  {
    plans: list(plan),
    ...mindFields,
    ...plotFields,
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
    pausedSplitDraftId: str,
    recentSplits: list(viewport),
    recentRunIds: (ids) =>
      Array.isArray(ids) && ids.length <= 4 && ids.every(historyId) && new Set(ids).size === ids.length,
    splitPercent: number,
    noteId: str,
    noteFilter: str,
    compareRuns: strList,
    compareMetric: str,
    candidates: list(
      shape({}, { screening, bibKey: str, bib: validBib, venue: str, screeningHistory: list(screening) }),
    ),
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
    librarySort,
    libraryPage,
    noteViews: list(noteView),
    assistantDraft: str,
    assistantPaused: str,
    assistantDraftOnly: bool,
    assistantHistory: bool,
    assistantMemories,
    discoveryFeeds: list(feed),
    activeSearch: str,
    savedSearches: list(shape({ query: str, seen: strList }, { checked: number })),
    promptTemplates: list(shape({ id: str, name: str, text: str }, { locked: bool, disabled: bool })),
    comparisonIds: strList,
    supplement: shape(
      {
        id: str,
        submissionId: str,
        draftId: str,
        round: page,
        commentId: str,
        initial: shape(
          { venue: str, text: str, reply: str },
          { blockId: str, paragraph: str, runId: str, name: str, result: str },
        ),
      },
      {
        candidateId: str,
        planRunId: (value) => typeof value === 'string' && !!value.trim(),
        query: str,
        filter: (value) => value === 'all' || value === 'pending',
      },
    ),
    review,
    focus: anchor,
    returnTo: tab,
  },
)
