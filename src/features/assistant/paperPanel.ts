import { paperAt, paperTab, type Project } from '../../shared/model'
import { comparisonPapers } from '../library/matrixSession'
import { sortEntries } from '../library/organization'
import { accessLabel, entries, hasPdf, statusOf } from '../library/records'
import { validEvidence, validLocation } from '../library/reviewHistory'
import { columns, keys } from '../library/shared'
import { reviewed } from '../library/surveyFindings'
import { groupAnnotations, labels, styleOf } from '../reader/markup'
import { paperStudies, rangeLabel, taskLabel } from '../reader/studyRecords'
import { evidenceIndex, filterLinks } from '../research/evidenceReferences'
import { links } from '../research/shared'
import { projectNames } from '../workspace/projectNames'
import type { PanelContent, PanelRow } from './panelTypes'

type PaperMode = 'pendingPapers' | 'studies' | 'marks' | 'gaps' | 'evidence' | 'origins' | 'usages'

function excerpt(text: string) {
  const line = text.trim().replace(/\s+/gu, ' ')
  return line.length > 120 ? line.slice(0, 119).replace(/[\uD800-\uDBFF]$/, '') + '…' : line
}

function pendingPapers(p: Project): PanelContent {
  const pending = entries(p).filter((item) => statusOf(item) === 'pending')
  const rows = sortEntries(pending, p.librarySort).map((item): PanelRow => {
    const { id, title, authors, year, venue } = item
    const access = accessLabel(item)
    return {
      id: 'pending:' + id,
      title,
      detail: excerpt([access, year, authors, venue].filter(Boolean).join(' · ')),
      target: hasPdf(item)
        ? { place: { tab: paperTab(id) } }
        : { hit: { tab: 'papers', title, category: '文献 · ' + access, candidateId: id } },
    }
  })
  return { rows, empty: '暂无待筛选的文献' }
}

function studies(p: Project): PanelContent {
  const records = p.papers.flatMap((paper) =>
    paperStudies(paper.studies, paper.id).map((study) => ({ paper, study })),
  )
  records.sort((a, b) => b.study.created - a.study.created)
  const rows = records.map(({ paper, study }): PanelRow => {
    const category = taskLabel(study) + ' · ' + rangeLabel(study)
    return {
      id: 'study:' + paper.id + ':' + study.id,
      title: paper.title,
      detail: category + ' · ' + excerpt(study.text),
      target: { hit: { tab: paperTab(paper.id), title: paper.title, category, studyId: study.id } },
    }
  })
  return { rows, empty: '暂无已保留的研读记录' }
}

function marks(p: Project): PanelContent {
  const paper = paperAt(p)
  if (!paper) return { rows: [], empty: '请先打开文献' }
  const rows: PanelRow[] = []
  for (const [page, items] of groupAnnotations(paper.annotations ?? [], paper.page, false)) {
    for (const mark of items) {
      const { source } = mark
      if (!validLocation(paper.id, source)) continue
      const kind = labels[styleOf(mark)]
      const note = mark.note.trim()
      const quote = source.quote.trim()
      const detail = note && quote && note !== quote ? kind + ' · ' + excerpt(quote) : kind
      rows.push({
        id: 'mark:' + paper.id + ':' + mark.id,
        group: '第 ' + page + ' 页',
        title: excerpt(note || quote || kind),
        detail: note || quote ? detail : undefined,
        target: { source },
      })
    }
  }
  return { rows, empty: '当前文献暂无标注' }
}

function matrix(p: Project, mode: 'gaps' | 'evidence'): PanelContent {
  const papers = comparisonPapers(p).papers
  const names = projectNames(papers.map(({ id, title }) => ({ id, name: title })))
  const rows: PanelRow[] = []
  for (const paper of papers) {
    for (const field of keys) {
      const source = paper.evidence?.[field]
      const text = paper[field].trim()
      const id = mode + ':' + paper.id + ':' + field
      const group = names.get(paper.id)
      if (text && source && validEvidence(paper.id, source)) {
        if (mode !== 'evidence') continue
        const state = reviewed(paper, field) ? '已核对' : '待核对'
        rows.push({
          id,
          group,
          title: columns[field] + ' · 第 ' + source.page + ' 页 · ' + state,
          detail: excerpt(text),
          target: { source },
        })
      } else if (mode === 'gaps') {
        const title = columns[field] + (text ? ' · 待补出处' : ' · 待填写')
        // Opening an existing cell must not narrow the project's comparison selection.
        const matrixCell = { paperId: paper.id, field }
        rows.push({
          id,
          group,
          title,
          detail: text ? excerpt(text) : undefined,
          target: { hit: { tab: 'matrix', title, category: '文献对比', matrixCell } },
        })
      }
    }
  }
  if (mode === 'evidence') return { rows, empty: '暂无可定位的对比依据' }
  return { rows, empty: papers.length ? '对比项和出处均已填写' : '暂无可填写对比项的全文文献' }
}

function references(p: Project, mode: 'origins' | 'usages'): PanelContent {
  const all = links(p)
  const { files, rows: papers } = evidenceIndex(p, all, [])
  const titles = new Map(papers.map((paper) => [paper.id, paper.title]))
  const seen = new Set<string>()
  const rows: PanelRow[] = []
  for (const link of filterLinks(all, files, p.evidenceQuery ?? '', p.evidenceFilter)) {
    const { source, hit } = link
    if (mode === 'origins') {
      if (!source || !files.has(source.paperId) || !validLocation(source.paperId, source)) continue
      const key = JSON.stringify(source)
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({
        id: 'origin:' + rows.length,
        title: titles.get(source.paperId) + ' · 第 ' + source.page + ' 页',
        detail: excerpt(source.quote || link.detail),
        target: { source },
      })
    } else {
      const key = JSON.stringify(hit)
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({
        id: 'usage:' + rows.length,
        title: link.label,
        detail: excerpt(link.detail || link.web?.title || source?.quote || ''),
        target: { hit },
      })
    }
  }
  return { rows, empty: mode === 'origins' ? '暂无可定位的原文' : '暂无匹配的引用' }
}

export function paperPanel(p: Project, mode: PaperMode): PanelContent {
  if (mode === 'pendingPapers') return pendingPapers(p)
  if (mode === 'studies') return studies(p)
  if (mode === 'marks') return marks(p)
  if (mode === 'origins' || mode === 'usages') return references(p, mode)
  return matrix(p, mode)
}
