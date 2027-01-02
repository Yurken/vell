import type { Candidate, Screening, ReviewCell } from '../features/library/types'
export type MemoryScope = 'project' | 'pdf' | Exclude<Tab, `pdf:${string}`>
export type MemoryRange = { field: 'text' | 'pdf' | 'web' | 'result'; start: number; end: number }
export type MemoryOrigin = {
  kind: 'note' | 'run'
  id: string
  version: string
  range?: MemoryRange
  quoteKey?: string
}
export type AssistantMemory = {
  id: string
  text: string
  updated: number
  recall?: 'always' | 'relevant'
  triggers?: string[]
  scope?: MemoryScope
  paused?: true
  origin?: MemoryOrigin
  additionalOrigins?: MemoryOrigin[]
}
export type PassageEdit = {
  draftId: string
  blockId: string
  start: number
  end: number
  baseline: string
  action: '润色' | '翻译' | '续写'
}
export type SubmissionMaterials = { abstract: string; letter: string; review: string }
export type ReplyAddress = { submissionId: string; draftId: string; round: number; commentId: string }
export type ReplyTarget = ReplyAddress & { baseline: string; applied?: boolean }
export type SubmissionTarget = {
  submissionId: string
  draftId: string
  venue: string
  field: keyof SubmissionMaterials
}
export type StudyTarget = {
  paperId: string
  task: '翻译' | '精读' | '复现提纲' | '架构图解'
  language?: string
  start: number
  count: number
}
export type StudyRecord = StudyTarget & {
  id: string
  created: number
  model?: string
  text: string
  // Keep searchable text and a reversible link to the PDF. Never store the rendered page.
  figure?: { data: string; rect: NonNullable<Source['rect']>; origin: 'import' | 'image' | 'page' }
}
export type AssistantMaterial = {
  // Local links only. Text stays behind the task-local read tool.
  searchOrigin?: {
    projectId: string
    id: string
    literal?: boolean
    hit: import('../features/workspace/find').Hit
  }
  captureOrigin?: 'external' | 'quick' | 'ocr'
  originRunId?: string
  runId?: string
  extraSources?: Source[]
  replyOrigin?: ReplyAddress & { state: string }
  matrix?: boolean
  web?: WebExcerpt
  submissionTarget?: SubmissionTarget
  passage?: PassageEdit
  label: string
  text: string
  source?: Source
}
export type PromptTemplate = { id: string; name: string; text: string; locked?: boolean; disabled?: boolean }
export type Prepare = (input: {
  attachReferences?: boolean
  prompt: string
  materials: AssistantMaterial[]
  isolated?: boolean
  onAccepted?: () => void
}) => void
export type Source = {
  paperId: string
  page: number
  quote: string
  textRegion?: boolean
  rect?: { x: number; y: number; w: number; h: number }
  start?: number
  end?: number
}

export type LineTranslation = {
  id: string
  source: Pick<Source, 'paperId' | 'page' | 'quote'> & { start: number; end: number }
  language: string
  text: string
  hidden?: boolean
}

export type Theme = 'light' | 'dark' | 'system'
export type Tab =
  | 'home'
  | 'papers'
  | 'notes'
  | 'mindmap'
  | 'experiments'
  | 'git'
  | 'plots'
  | 'write'
  | 'submission'
  | 'matrix'
  | 'evidence'
  | `pdf:${string}`
export interface Paper {
  studies?: StudyRecord[]
  lineTranslations?: LineTranslation[]
  id: string
  title: string
  fileName: string
  size: number
  page: number
  spread?: boolean
  zoom: number
  scroll: number
  authors: string
  bibKey?: string
  bib?: Candidate['bib']
  venue?: string
  screeningHistory?: Screening[]
  year: string
  doi: string
  tags: string
  remarkSide?: 'left' | 'right'
  annotations?: {
    id: string
    source: Source
    note: string
    kind?: 'highlight' | 'underline' | 'strike' | 'rectangle' | 'ellipse'
    color?: 'amber' | 'green' | 'blue' | 'rose' | 'purple'
  }[]
  abstract?: string
  screening?: Screening
  checks?: Partial<Record<'method' | 'dataset' | 'result', ReviewCell>>
  evidence?: Partial<Record<'method' | 'dataset' | 'result', Source>>
  method: string
  dataset: string
  result: string
  added: number
}
// A local adoption record. The source holds the frozen PDF anchor, including
// a crop or verbatim text. Never put personal corrections in Source.quote.
export type AnnotationLink = {
  id: string
  paperId: string
  field: 'note' | 'quote' | 'excerpt'
  text: string
  start?: number
}
// Each premise freezes a PDF selection. Scope is the reader's own interpretation.
export type NotePremise = { source: Source; scope?: string }
export type NoteVersion = {
  premises?: NotePremise[]
  annotation?: AnnotationLink
  id: string
  created: number
  text: string
  label?: string
  automatic?: boolean
  wikiTargets?: { title: string; noteId: string }[]
  ambiguousLinks?: string[]
}
export type WebExcerpt = {
  id: string
  title: string
  authors: string
  year: string
  doi: string
  url: string
  accessed: string
  quote: string
}
export type Reference = Pick<
  Paper,
  'id' | 'title' | 'authors' | 'year' | 'doi' | 'bibKey' | 'venue' | 'bib'
> & {
  url?: string
  accessed?: string
}
export const maxNoteTitle = 200
export interface Note {
  premises?: NotePremise[]
  title?: string
  pinned?: boolean
  annotation?: AnnotationLink
  web?: WebExcerpt
  versions?: NoteVersion[]
  ambiguousLinks?: string[]
  fileName?: string
  wikiTargets?: { title: string; noteId: string }[]
  id: string
  text: string
  source?: Source
  modified: number
}
export function blockSources(b: Pick<Block, 'source' | 'extraSources'>): Source[] {
  return b.source ? [b.source, ...(b.extraSources ?? [])] : [...(b.extraSources ?? [])]
}
// Keep every selection for navigation. Render one citation for each paper/page pair.
export function citedPages(b: Pick<Block, 'source' | 'extraSources'>): Source[] {
  const seen = new Set<string>()
  return blockSources(b).filter((s) => {
    const key = s.paperId + ':' + s.page
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
export type Attachment = { id: string; size: number; name: string; kind: 'png' | 'pdf' }
export interface Block {
  tex?: { before: string; after: string }
  // Bibliography only. An imported citation key does not identify a PDF page or quotation.
  referenceIds?: string[]
  annotation?: AnnotationLink
  noteAt?: number
  image?: Attachment
  embedded?: true
  extraSources?: Source[]
  matrixCell?: { paperId: string; field: 'method' | 'dataset' | 'result' }
  surveyText?: string
  web?: WebExcerpt
  noteId?: string
  figure?: boolean
  id: string
  text: string
  source?: Source
  runId?: string
  runIds?: string[]
  metricSummary?: import('../features/experiments/metricMath').MetricRecord
  section?: boolean
}
export type TexDocument = { head: string; tail: string }
export type TexFile = { name: string; text: string }
// The main source lives in the existing editable draft. Only companions need their own text.
export type TexProject = { main: string; files: TexFile[] }
export type Snapshot = {
  tex?: TexDocument
  texProject?: TexProject
  label?: string
  id: string
  title: string
  created: number
  memo?: string
  blocks: Block[]
  papers?: Reference[]
  runs?: Pick<Run, 'id' | 'name' | 'result' | 'source'>[]
}
export type TexPosition = { name: string; offset: number; end?: number; backward?: boolean }
export interface Draft {
  tex?: TexDocument
  texProject?: TexProject
  modified?: number
  id: string
  title: string
  blocks: Block[]
  versions: Snapshot[]
  memo?: string
  frozenPapers?: Snapshot['papers']
  frozenRuns?: Snapshot['runs']
  cursor?: {
    blockId: string
    offset: number
    end?: number
    backward?: boolean
    selectionAt?: number
    tex?: TexPosition
  }
  lastRewrite?: { before: Block; after: Block; messageId?: string; proposalId?: string }
  lastInsert?: {
    id: string
    text: string
    after: string
    replaced?: Block
    batch?: { id: string; text: string }[]
  }
}
export type CodeFile = { path: string; text: string; sha256: string }
export type CodeSnapshot = { id: string; name: string; created: number; files: CodeFile[] }
export type Run = {
  outcome?: boolean
  expected?: string
  fromStudy?: { id: string; paperId: string; page: number }
  attachments?: Attachment[]
  retry?: boolean
  group?: string
  seed?: string
  sampleCount?: number
  unit?: string
  interpretation?: string
  codeSnapshotId?: string
  status?: '计划中' | '已记录' | '失败'
  failure?: string
  previousId?: string
  id: string
  name: string
  config: string
  result: string
  planId?: string
  reported?: string
  revision?: string
  environment?: string
  dataVersion?: string
  repository?: string
  log: string
  created: number
  source?: Source
}
export type HistoricalReviewRound = {
  number?: number
  decisions: { id: string; verdict: string; receivedAt: string; rawRound?: string }[]
  comments: {
    id: string
    reviewer: string
    text: string
    reply: string
    resolved: boolean
    rawRound?: string
  }[]
}
export type Submission = {
  historicalReviews?: HistoricalReviewRound[]
  materials?: SubmissionMaterials
  sentMaterials?: SubmissionMaterials
  venueUrl?: string
  previousId?: string
  round?: number
  checklist?: { id: string; label: string; done: boolean }[]
  id: string
  venue: string
  deadline: string
  status: '准备中' | '已投稿' | '返修' | '录用' | '退稿'
  draftId: string
  snapshot?: Snapshot
  submittedPdf?: { id: string; size: number; created: number; origin: 'compiled' | 'file' }
  comments: {
    originSubmissionId?: string
    historicalCommentId?: string
    recheck?: string
    reviewed?: {
      paragraph?: string
      run?: { name: string; result: string }
      metricSummary?: Block['metricSummary']
    }
    id: string
    text: string
    reply: string
    resolved: boolean
    runId?: string
    blockId?: string
  }[]
}
export type ModelProfile = {
  id: string
  provider: 'openai' | 'anthropic' | 'responses' | 'codex'
  baseUrl: string
  model: string
  useSavedKey?: boolean
  contextWindow?: number
  offline: boolean
  tools: boolean
  updated: number
  favorite?: boolean
}
export type Message = {
  toolDetails?: {
    index: number
    name: string
    ms: number
    status: 'complete' | 'failed' | 'cancelled' | 'interactive' | 'skipped'
  }[]
  receipts?: import('../features/assistant/checkpoints').Receipt[]
  // Tool slots are PDF locations followed by text materials. Images bypass the
  // reader, so keep the original label index for each tracked slot.
  coverage?: { total: number; pages: number[]; partial?: number[]; order?: number[] }
  context?: {
    capacity: number
    estimated: number
    history: number
    summarized: number
    used?: number
    pruned?: number
  }
  replyTarget?: ReplyTarget
  matrix?: boolean
  // A failed comparison can reopen its selection, even if no source was read.
  matrixRetry?: Source[]
  study?: StudyTarget
  web?: WebExcerpt
  webChoices?: WebExcerpt[]
  submissionTarget?: SubmissionTarget
  provider?: ModelProfile['provider']
  created?: number
  model?: string
  usage?: { input?: number; output?: number; calls: number; partial?: boolean }
  id: string
  sessionId?: string
  question: string
  unsent?: boolean
  excludeFromHistory?: boolean
  materialLabels?: string[]
  memoryRefs?: Pick<AssistantMemory, 'id' | 'updated'>[]
  // Only fully read manual selections. Index points into materialLabels, not the tool slot.
  materialMemoryRefs?: (Pick<AssistantMemory, 'id' | 'updated'> & { index: number })[]
  skippedMemories?: number
  conflictingMemories?: number
  passage?: PassageEdit & { applied?: boolean }
  materialSources?: Source[]
  runChoices?: { id: string; baseline: string }[]
  visuals?: import('../features/assistant/visualProposal').VisualProposal[]
  answer: string
  source?: Source
  proposal?: {
    text: string
    id: string
    status: 'pending' | 'applied' | 'declined'
    draftId: string
    target: string
    baseline: string
    source?: Source
  }
  tools?: string[]
  error?: string
  busy?: boolean
}
export type Viewport = {
  spread?: boolean
  paperId: string
  page: number
  scroll: number
  zoom: number
  focus?: Source
}
export type NoteView = {
  id: string
  modified: number
  start: number
  end: number
  backward?: boolean
  top: number
  previewTop?: number
  listTop?: number
}
export type Place = {
  librarySort?: Project['librarySort']
  libraryPage?: Project['libraryPage']
  tab: Tab
  runId?: string
  planId?: string
  plotId?: string
  mindMapId?: string
  mindNodeId?: string
  evidenceFilter?: string
  evidenceView?: 'list' | 'map' | 'time'
  evidenceQuery?: string
  focus?: Source
  returnTo?: Tab
  peek?: Viewport
  page?: number
  scroll?: number
  zoom?: number
  spread?: boolean
  noteId?: string
  noteFilter?: string
  draftId?: string
  cursor?: Draft['cursor']
  review?: Project['review']
  offset?: number
  split?: Viewport
  filter?: string
  libraryTopic?: string
  libraryFilter?: Project['libraryFilter']
}
export type PlanVersion = {
  text: string
  created: number
  sources: { kind: '支持' | '反例' | '参考'; source: Source }[]
}
export type PlanItem = {
  id: string
  kind: '假设' | '开放问题' | '任务' | '学习路线'
  done: boolean
  completedAt?: number
  date: string
  versions: PlanVersion[]
}
export const mindStyleIds = [
  'pencil',
  'marker',
  'crayon',
  'chalk',
  'vell',
  'pastel',
  'ink',
  'garden',
  'sunset',
  'blueprint',
  'paper',
  'candy',
  'ocean',
  'mono',
  'night',
  'neon',
] as const
export const mindLayouts = ['side', 'right', 'left', 'down'] as const
export type MindStyleId = (typeof mindStyleIds)[number]
export type MindLayout = (typeof mindLayouts)[number]
export type MindNode = {
  format?: import('../features/mindmap/format').NodeFormatting
  content?: import('../features/mindmap/content').NodeContentData
  branch?: import('../features/mindmap/options').BranchOptions
  id: string
  parentId?: string
  topic: string
  direction?: 0 | 1
  expanded?: boolean
  source?: Source
  noteId?: string
}
// The first node is the root. Its topic doubles as the map's title.
export type MindMap = {
  canvas?: import('../features/mindmap/options').SheetOptions
  presentation?: import('../features/mindmap/presentation').PresentationSettings
  id: string
  nodes: MindNode[]
  updated: number
  style?: MindStyleId
  layout?: MindLayout
}
export const recentKinds = ['pdf', 'note', 'mindmap', 'draft', 'run'] as const
export type RecentItem = { kind: (typeof recentKinds)[number]; id: string }
export const recentItemLimit = 6
export interface Project {
  noteViews?: NoteView[]
  libraryPage?: { papers?: string; matrix?: string; left?: number; size?: number }
  deletedNotes?: { note: Note; deleted: number; position: number }[]
  paperVersions?: { a: string; b: string }[]
  topics?: { id: string; name: string; parentId?: string; entryIds: string[] }[]
  libraryTopic?: string
  librarySort?: 'default' | 'title' | 'year-desc' | 'year-asc' | 'author'
  libraryCollapsed?: string[]
  plans?: PlanItem[]
  planId?: string
  mindMaps?: MindMap[]
  plots?: import('../features/plots/model').ResearchFigure[]
  plotId?: string
  mindThemes?: import('../features/mindmap/options').SavedTheme[]
  mindMapId?: string
  mindNodeId?: string
  evidenceFilter?: string
  evidenceMap?: boolean
  evidenceTimeline?: boolean
  evidenceQuery?: string
  venues?: import('../features/venues/types').Venue[]
  discoveryFeeds?: import('../features/library/types').DiscoveryFeed[]
  activeSearch?: string
  savedSearches?: { query: string; seen: string[]; checked?: number }[]
  recent?: Tab[]
  recentItems?: RecentItem[]
  pinned?: Tab[]
  history?: { back: Place[]; forward: Place[] }
  peek?: Viewport
  split?: Viewport
  lastSplit?: Viewport
  pausedSplitDraftId?: string
  recentSplits?: Viewport[]
  recentRunIds?: string[]
  splitPercent?: number
  noteId?: string
  noteFilter?: string
  compareRuns?: string[]
  compareMetric?: string
  id: string
  name: string
  question: string
  removedPapers?: {
    paper: Paper
    removed: number
    topicIds: string[]
    compared?: boolean
    position?: number
  }[]
  papers: Paper[]
  candidates?: Candidate[]
  libraryFilter?: 'all' | 'full' | 'abstract' | 'pending' | 'included' | 'excluded'
  assistantMemories?: AssistantMemory[]
  assistantDraft?: string
  assistantPaused?: string
  assistantDraftOnly?: boolean
  /** Legacy backup field. Conversation history is now scoped by session and grants. */
  assistantHistory?: boolean
  promptTemplates?: PromptTemplate[]
  comparisonIds?: string[]
  notes: Note[]
  drafts: Draft[]
  draftId: string
  runs: Run[]
  codeSnapshots?: CodeSnapshot[]
  submissions: Submission[]
  supplement?: ReplyAddress & {
    id: string
    filter?: 'all' | 'pending'
    query?: string
    candidateId?: string
    planRunId?: string
    initial: {
      venue: string
      text: string
      reply: string
      blockId?: string
      paragraph?: string
      runId?: string
      name?: string
      result?: string
    }
  }
  review?: {
    submissionId: string
    commentId?: string
    filter?: 'all' | 'pending' | 'resolved'
    query?: string
  }
  messages: Message[]
  sessionId: string
  view: Tab
  tabs: Tab[]
  filter: string
  focus?: Source
  returnTo?: Tab
  scrolls: Partial<Record<Tab, number>>
}
export type PrivacyLock = { idleMinutes: 0 | 1 | 5 | 15 | 30; onBlur: boolean }
export interface Workspace {
  privacyLock?: PrivacyLock
  hiddenTabs?: Tab[]
  modelProfiles?: ModelProfile[]
  promptTemplates?: PromptTemplate[]
  schema: 1
  active: string
  projects: Project[]
  theme: Theme
  desktopShortcut?: boolean
  selectionShortcut?: boolean
  autoAllowProjectReads?: boolean
  settings: {
    provider: ModelProfile['provider']
    baseUrl: string
    model: string
    useSavedKey?: boolean
    contextWindow?: number
    offline: boolean
    allowSearch?: boolean
    tools?: boolean
  }
}
export type EditProject = (change: (project: Project) => void) => void
export type EditWorkspace = (change: (workspace: Workspace) => void) => void
export type Go = (tab: Tab, focus?: Source) => void
export const uid = () => crypto.randomUUID() as string
export const paperTab = (paperId: string): Tab => `pdf:${paperId}`
export const paperAt = (p: Project) => {
  const paper = p.papers.find((f) => paperTab(f.id) === p.view)
  return paper && p.peek?.paperId === paper.id ? { ...paper, ...p.peek } : paper
}
export const currentDraft = (p: Project) => p.drafts.find((d) => d.id === p.draftId)!
export const currentProject = (w: Workspace) => w.projects.find((p) => p.id === w.active)!
export const newBlock = (text = '', section = false): Block => ({ id: uid(), text, section })
export const newDraft = (title = '未命名文稿'): Draft => ({
  id: uid(),
  title,
  blocks: [newBlock()],
  versions: [],
})
// A restored project also starts a new conversation. Keep the saved preferences
// intact and drop only the previous conversation's opt-outs.
export function freshConversation(p: Pick<Project, 'assistantMemories'>) {
  return {
    sessionId: uid(),
    assistantMemories: p.assistantMemories?.map((m) => {
      const copy = { ...m }
      delete copy.paused
      return copy
    }),
  }
}

export function createProject(name: string): Project {
  const draft = newDraft()
  return {
    id: uid(),
    name,
    question: '',
    papers: [],
    notes: [],
    runs: [],
    submissions: [],
    drafts: [draft],
    draftId: draft.id,
    sessionId: uid(),
    messages: [],
    view: 'home',
    tabs: ['home'],
    filter: '',
    scrolls: {},
  }
}
export function emptyWorkspace(): Workspace {
  const initial = createProject('我的研究')
  return {
    schema: 1,
    active: initial.id,
    projects: [initial],
    theme: 'system',
    settings: { provider: 'openai', baseUrl: '', model: '', offline: true, tools: true },
  }
}
