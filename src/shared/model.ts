export type Source = { paperId: string; page: number; quote: string; start?: number; end?: number }

export type Theme = 'light' | 'dark' | 'system'
export type Tab =
  | 'home'
  | 'papers'
  | 'notes'
  | 'experiments'
  | 'write'
  | 'submission'
  | 'matrix'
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
  evidence?: Partial<Record<'method' | 'dataset' | 'result', Source>>
  method: string
  dataset: string
  result: string
  added: number
}
export interface Note {
  id: string
  text: string
  source?: Source
  modified: number
}
export interface Block {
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
  blocks: Block[]
  papers?: Pick<Paper, 'id' | 'title' | 'authors' | 'year' | 'doi'>[]
  runs?: Pick<Run, 'id' | 'name' | 'result'>[]
}
export interface Draft {
  id: string
  title: string
  blocks: Block[]
  versions: Snapshot[]
  cursor?: { blockId: string; offset: number }
  lastInsert?: { id: string; text: string; after: string }
}
export type Run = {
  id: string
  name: string
  config: string
  result: string
  log: string
  created: number
  source?: Source
}
export type Submission = {
  id: string
  venue: string
  deadline: string
  status: '准备中' | '已投稿' | '返修' | '录用' | '退稿'
  draftId: string
  snapshot?: Snapshot
  comments: { id: string; text: string; reply: string; resolved: boolean; runId?: string }[]
}
export type Message = {
  id: string
  sessionId?: string
  question: string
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
export interface Project {
  id: string
  name: string
  question: string
  papers: Paper[]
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
  settings: {
    provider: 'openai' | 'anthropic' | 'responses'
    baseUrl: string
    model: string
    offline: boolean
    tools?: boolean
  }
}
export type EditProject = (change: (project: Project) => void) => void
export type EditWorkspace = (change: (workspace: Workspace) => void) => void
export type Go = (tab: Tab, focus?: Source) => void
export const uid = () => crypto.randomUUID() as string
export const paperTab = (paperId: string): Tab => `pdf:${paperId}`
export const paperAt = (p: Project) => p.papers.find((f) => paperTab(f.id) === p.view)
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
