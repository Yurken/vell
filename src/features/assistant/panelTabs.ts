import type { Tab } from '../../shared/model'

export const panelLabels = {
  assist: 'Vell',
  recent: '最近',
  notes: '摘录',
  pendingPapers: '待筛',
  studies: '研读',
  marks: '标注',
  gaps: '缺项',
  evidence: '依据',
  origins: '原文',
  usages: '引用',
  links: '关联',
  branches: '分支',
  tasks: '任务',
  planned: '计划',
  results: '结果',
  figures: '图表',
  metrics: '指标',
  outline: '章节',
  sources: '来源',
  checklist: '清单',
  comments: '意见',
}

export type Mode = keyof typeof panelLabels
export type ContextMode = Exclude<Mode, 'assist' | 'notes' | 'sources'>
type Page = Exclude<Tab, `pdf:${string}`> | 'pdf'
type Tool = Exclude<Mode, 'assist'>

const tools: Record<Page, [Tool, Tool]> = {
  home: ['recent', 'notes'],
  papers: ['pendingPapers', 'studies'],
  pdf: ['notes', 'marks'],
  matrix: ['gaps', 'evidence'],
  evidence: ['origins', 'usages'],
  notes: ['notes', 'links'],
  mindmap: ['branches', 'tasks'],
  experiments: ['planned', 'results'],
  git: ['planned', 'results'],
  plots: ['figures', 'metrics'],
  write: ['outline', 'sources'],
  submission: ['checklist', 'comments'],
}

export function panelTabs(view: Tab): Mode[] {
  const page = view.startsWith('pdf:') ? 'pdf' : (view as Page)
  return ['assist', ...tools[page]]
}
