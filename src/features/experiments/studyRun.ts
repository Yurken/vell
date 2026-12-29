import type { Project, Run, StudyRecord } from '../../shared/model'
import { studySource } from '../reader/studyRecords'
import type { RunInput } from './shared'
import { saveRecords } from './recordChanges'

export function existingStudyRun(project: Project, record: StudyRecord, page?: number) {
  const related = project.runs.filter(
    ({ fromStudy: s }) => s && s.id === record.id && s.paperId === record.paperId && s.page === page,
  )
  return related.find((run) => !run.previousId) ?? related[0]
}

export function studyRunDraft(project: Project, record: StudyRecord, page?: number): RunInput | undefined {
  if (record.task !== '复现提纲' || !record.text.trim()) return
  const paper = project.papers.find((f) => f.id === record.paperId)
  const source = studySource(record, page)
  if (!paper || !source) return
  return {
    name: paper.title + ' · 复现',
    config: record.text.trim(),
    source,
    fromStudy: { paperId: record.paperId, id: record.id, page: source.page },
    status: '计划中',
    log: '',
    result: '',
  }
}

export function saveStudyRun(project: Project, record: StudyRecord, page: number, draft: RunInput) {
  const live = project.papers.find((f) => f.id === record.paperId)?.studies?.find((r) => r.id === record.id)
  if (
    !live ||
    live.paperId !== record.paperId ||
    live.created !== record.created ||
    live.text !== record.text ||
    live.start !== record.start ||
    live.count !== record.count ||
    live.task !== record.task
  )
    return '研读内容已变化，请重新打开记录。'
  const initial = studyRunDraft(project, live, page)
  if (!initial?.fromStudy || !draft.name.trim() || draft.status !== '计划中')
    return '请确认实验名称、状态和对应页。'
  if (existingStudyRun(project, live, page)) return '这页提纲已有实验记录。'
  if (draft.planId && !project.plans?.some((plan) => plan.id === draft.planId))
    return '研究计划已变化，请重新选择。'
  return (
    saveRecords(project, [{ ...draft, source: initial.source, fromStudy: initial.fromStudy }]) || undefined
  )
}

export function studyOfRun(project: Project, run: Run) {
  const ref = run.fromStudy
  if (!ref) return
  const paper = project.papers.find((f) => f.id === ref.paperId)
  const record = paper?.studies?.find(
    (r) => r.id === ref.id && r.paperId === ref.paperId && r.task === '复现提纲',
  )
  if (!record) return
  const source = studySource(record, ref.page)
  if (source) return { record, source }
}
