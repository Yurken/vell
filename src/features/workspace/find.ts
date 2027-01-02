import { duplicateRunNames } from '../experiments/runNames'
import { premiseText } from '../notes/premises'
import { texRecords, type TexMatch } from '../search/texSearch'
import { literalPattern, findAnnotations } from '../search/annotationSearch'
import { paperTab, currentDraft, type MemoryOrigin, type Project, type Source, type Tab } from '../../shared/model'
const labels = {
  home: '项目概览',
  papers: '文献库',
  notes: '笔记',
  mindmap: '思维导图',
  write: '写作',
  experiments: '实验',
  git: 'Git 仓库',
  plots: '绘图',
  submission: '投稿',
  matrix: '文献对比',
  evidence: '证据关系',
}
export const tabs = Object.keys(labels) as (keyof typeof labels)[]
export function label(p: Project, tab: Tab): string {
  if (tab === 'write') return currentDraft(p).title
  if (tab.startsWith('pdf:')) return p.papers.find((f) => paperTab(f.id) === tab)?.title ?? '文献'
  return labels[tab as keyof typeof labels]
}
export type Hit = {
  annotationId?: string
  annotationField?: 'note' | 'quote'
  tool?: import('../tools/catalog').ToolId
  studyId?: string
  attachmentId?: string
  venue?: import('../venues/types').Venue
  submissionField?: keyof import('../../shared/model').SubmissionMaterials
  checkItemId?: string
  matrixCell?: import('../../shared/model').Block['matrixCell']
  title: string
  category: string
  tab: Tab
  source?: Source
  draftId?: string
  texMatch?: TexMatch
  noteMatch?: { id: string; start: number; quote: string }
  noteId?: string
  plotId?: string
  mindMapId?: string
  mindNodeId?: string
  runId?: string
  runMatch?: MemoryOrigin
  fromRunId?: string
  submittedBlockId?: string
  submitted?: boolean
  comparisonId?: string
  candidateId?: string
  planId?: string
  review?: Project['review']
  passage?: { blockId: string; offset: number; length: number; citation?: Pick<Source, 'paperId' | 'page'> }
}
export function find(p: Project, query: string): Hit[] {
  const q = query.trim().toLocaleLowerCase()
  const includes = (s: string) => s.toLocaleLowerCase().includes(q)
  const hits: Hit[] = []
  for (const paper of p.papers) {
    if (
      includes(
        [
          paper.title,
          paper.fileName,
          paper.authors,
          paper.doi,
          paper.venue,
          paper.bibKey,
          paper.abstract,
          paper.tags,
          paper.year,
        ].join(' '),
      )
    )
      hits.push({ title: paper.title, tab: paperTab(paper.id), category: '文献' })
    if (q) {
      for (const study of paper.studies ?? []) {
        if (study.paperId !== paper.id) continue
        const range =
          '第 ' + study.start + (study.count > 1 ? '–' + (study.start + study.count - 1) : '') + ' 页'
        const category = [study.figure ? '架构图解' : study.task, study.language, paper.title, range]
          .filter(Boolean)
          .join(' · ')
        if (!includes(study.text) && !includes(category)) continue
        const i = study.text.toLocaleLowerCase().indexOf(q)
        const start = Math.max(0, i - 20)
        hits.push({
          tab: paperTab(paper.id),
          studyId: study.id,
          category,
          title: study.text.slice(start, start + 140),
        })
      }
      for (const hit of findAnnotations(paper, query)) hits.push(hit)
      for (const field of ['method', 'dataset', 'result'] as const)
        if (includes(paper[field]))
          hits.push({
            title: paper[field],
            tab: 'matrix',
            comparisonId: paper.id,
            matrixCell: { paperId: paper.id, field },
            source: paper.evidence?.[field],
            category: '文献对比 · ' + paper.title,
          })
    }
  }
  for (const c of p.candidates ?? []) {
    if (includes([c.title, c.authors, c.venue, c.year, c.doi, c.bibKey, c.tags, c.abstract].join(' ')))
      hits.push({
        title: c.title,
        tab: 'papers',
        category: c.abstract ? '文献 · 仅摘要' : '文献 · 仅书目',
        candidateId: c.id,
      })
  }
  for (const n of p.notes) {
    const title = n.title?.trim()
    if (
      (title && includes(title)) ||
      includes([n.text, n.source?.quote, n.web?.title, n.web?.url, n.web?.quote, premiseText(n.premises)].join(' '))
    )
      hits.push({
        title: title || n.text || n.source?.quote || '空白笔记',
        tab: 'notes',
        category: '笔记',
        noteId: n.id,
      })
  }
  for (const map of p.mindMaps ?? []) {
    for (const node of map.nodes) {
      if (!q && node.parentId) continue
      const text = [node.topic, node.content?.note, node.content?.tags?.join(' '), node.branch?.summary]
      if (!includes(text.join(' '))) continue
      hits.push({
        title: node.topic,
        category: node.parentId ? '思维导图 · ' + map.nodes[0].topic.slice(0, 60) : '思维导图',
        tab: 'mindmap',
        mindMapId: map.id,
        mindNodeId: node.id,
      })
    }
  }
  for (const plot of p.plots ?? []) {
    if (includes(plot.name))
      hits.push({ title: plot.name, tab: 'plots', category: '绘图', plotId: plot.id })
  }
  const literal = q && literalPattern(query)
  for (const d of p.drafts) {
    if (includes(d.title)) hits.push({ title: d.title, category: '文稿', tab: 'write', draftId: d.id })
    if (!literal) continue
    for (const row of texRecords(d)) {
      if (row.title && literal.test(row.title)) {
        hits.push({ ...row.hit, title: row.title })
        continue
      }
      const [text] = row.fields
      const match = literal.exec(text)
      if (!match) continue
      const offset = match.index
      const length = match[0].length
      hits.push({
        ...row.hit,
        title: (offset > 18 ? '…' : '') + text.slice(Math.max(0, offset - 18), offset + length + 50),
        texMatch: { ...row.hit.texMatch, offset, length },
      })
    }
    for (const b of d.blocks) {
      const match = literal.exec(b.text)
      const offset = match?.index ?? -1
      if (offset < 0 && b.image && includes(b.image.name)) {
        hits.push({
          title: b.image.name,
          category: d.title + ' · 插图',
          tab: 'write',
          draftId: d.id,
          passage: { blockId: b.id, offset: 0, length: 0 },
          attachmentId: b.image.id,
        })
      }
      if (!match) continue
      const title =
        (offset > 18 ? '…' : '') + b.text.slice(Math.max(0, offset - 18), offset + match[0].length + 50)
      hits.push({
        title,
        category: d.title,
        tab: 'write',
        draftId: d.id,
        passage: { blockId: b.id, offset, length: match[0].length },
      })
    }
  }
  if (p.question && includes(p.question)) hits.push({ title: p.question, tab: 'home', category: '研究问题' })
  for (const item of p.plans ?? []) {
    const text = item.versions[0].text
    if (includes(text)) hits.push({ title: text, tab: 'home', category: item.kind, planId: item.id })
  }
  const names = duplicateRunNames(p.runs)
  for (const r of p.runs) {
    const title = names.get(r.id) ?? r.name
    if (q)
      for (const a of r.attachments ?? []) {
        if (includes(a.name))
          hits.push({
            title: a.name,
            category: '实验附件 · ' + title,
            tab: 'experiments',
            runId: r.id,
            attachmentId: a.id,
          })
      }
    if (
      includes(
        [
          title,
          r.config,
          r.result,
          r.log,
          r.failure,
          r.environment,
          r.revision,
          r.dataVersion,
          r.repository,
        ].join(' '),
      )
    )
      hits.push({ title, category: '实验', tab: 'experiments', runId: r.id })
  }
  for (const entry of p.submissions) {
    if (q && entry.materials) {
      for (const field of ['abstract', 'letter', 'review'] as const) {
        const text = entry.materials[field]
        if (includes(text))
          hits.push({
            title: text,
            category: entry.venue + ' · ' + { abstract: '摘要', letter: '投稿信', review: '预审意见' }[field],
            tab: 'submission',
            review: { submissionId: entry.id },
            submissionField: field,
          })
      }
    }
    if (includes(entry.venue))
      hits.push({
        title: entry.venue,
        category: '投稿',
        tab: 'submission',
        review: { submissionId: entry.id },
      })
    if (q)
      for (const c of entry.comments) {
        const text = [c.text, c.reply].find(includes)
        if (text)
          hits.push({
            title: text,
            category: entry.venue + ' · ' + (text === c.text ? '审稿意见' : '回复'),
            tab: 'submission',
            review: { submissionId: entry.id, commentId: c.id },
          })
      }
  }
  for (const tab of tabs) if (includes(labels[tab])) hits.push({ title: labels[tab], category: '前往', tab })
  return hits
}
