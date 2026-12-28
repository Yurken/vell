import type { Candidate, Screening, ReviewCell } from '../features/library/types'
export type AssistantMaterial = { label: string; text: string; source?: Source }
export type PromptTemplate = { id: string; name: string; text: string; locked?: boolean }
export type Prepare = (input: { prompt: string; materials: AssistantMaterial[] }) => void
export type Source = {
  paperId: string
  page: number
  quote: string
  rect?: { x: number; y: number; w: number; h: number }
  start?: number
  end?: number
}

export type Theme = 'light' | 'dark' | 'system'
export type Tab =
  | 'home'
  | 'papers'
  | 'notes'
  | 'experiments'
  | 'write'
  | 'submission'
  | 'matrix'
  | 'plan'
  | 'evidence'
  | 'tools'
  | `pdf:${string}`
export interface Paper {
  id: string
  title: string
  fileName: string
  size: number
  page: number
  zoom: number
  scroll: number
  authors: string
  year: string
  doi: string
  tags: string
  annotations?: { id: string; source: Source; note: string }[]
  abstract?: string
  screening?: Screening
  checks?: Partial<Record<'method' | 'dataset' | 'result', ReviewCell>>
  evidence?: Partial<Record<'method' | 'dataset' | 'result', Source>>
  method: string
  dataset: string
  result: string
  added: number
}
export interface Note {
  fileName?: string
  wikiTargets?: { title: string; noteId: string }[]
  id: string
  text: string
  source?: Source
  modified: number
}
export interface Block {
  figure?: boolean
  id: string
  text: string
  source?: Source
  runId?: string
  section?: boolean
}
export type Snapshot = {
  id: string
  title: string
  created: number
  memo?: string
  blocks: Block[]
  papers?: Pick<Paper, 'id' | 'title' | 'authors' | 'year' | 'doi'>[]
  runs?: Pick<Run, 'id' | 'name' | 'result'>[]
}
export interface Draft {
  id: string
  title: string
  blocks: Block[]
  versions: Snapshot[]
  memo?: string
  frozenPapers?: Snapshot['papers']
  frozenRuns?: Snapshot['runs']
  cursor?: { blockId: string; offset: number }
  lastInsert?: {
    id: string
    text: string
    after: string
    replaced?: Block
    batch?: { id: string; text: string }[]
  }
}
export type Run = {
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
export type Submission = {
  previousId?: string
  round?: number
  checklist?: { id: string; label: string; done: boolean }[]
  id: string
  venue: string
  deadline: string
  status: '准备中' | '已投稿' | '返修' | '录用' | '退稿'
  draftId: string
  snapshot?: Snapshot
  comments: { id: string; text: string; reply: string; resolved: boolean; runId?: string; blockId?: string }[]
}
export type Message = {
  id: string
  sessionId?: string
  question: string
  excludeFromHistory?: boolean
  materialLabels?: string[]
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
export type Viewport = { paperId: string; page: number; scroll: number; zoom: number; focus?: Source }
export type Place = {
  tab: Tab
  planId?: string
  evidenceFilter?: string
  focus?: Source
  returnTo?: Tab
  peek?: Viewport
  page?: number
  scroll?: number
  zoom?: number
  noteId?: string
  noteFilter?: string
  draftId?: string
  cursor?: Draft['cursor']
  review?: Project['review']
  offset?: number
  split?: Viewport
  filter?: string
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
  date: string
  versions: PlanVersion[]
}
export interface Project {
  plans?: PlanItem[]
  planId?: string
  evidenceFilter?: string
  evidenceMap?: boolean
  savedSearches?: { query: string; seen: string[]; checked?: number }[]
  recent?: Tab[]
  pinned?: Tab[]
  history?: { back: Place[]; forward: Place[] }
  peek?: Viewport
  split?: Viewport
  lastSplit?: Viewport
  noteId?: string
  noteFilter?: string
  compareRuns?: string[]
  id: string
  name: string
  question: string
  papers: Paper[]
  candidates?: Candidate[]
  libraryFilter?: 'all' | 'full' | 'abstract' | 'pending' | 'included' | 'excluded'
  assistantDraft?: string
  assistantHistory?: boolean
  promptTemplates?: PromptTemplate[]
  comparisonIds?: string[]
  notes: Note[]
  drafts: Draft[]
  draftId: string
  runs: Run[]
  submissions: Submission[]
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
export interface Workspace {
  schema: 1
  active: string
  projects: Project[]
  theme: Theme
  desktopShortcut?: boolean
  settings: {
    provider: 'openai' | 'anthropic' | 'responses'
    baseUrl: string
    model: string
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
