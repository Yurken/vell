import type { Source, StudyRecord, StudyTarget } from '../../shared/model'
import { validStudyRange, tasks } from './study'

export const endPage = (target: StudyTarget) => target.start + target.count - 1

export function rangeLabel(target: StudyTarget) {
  return '第 ' + target.start + (target.count > 1 ? '–' + endPage(target) : '') + ' 页'
}

export function taskLabel({ task, language, figure }: StudyTarget & Pick<StudyRecord, 'figure'>) {
  if (figure) return '架构图解'
  return task === '翻译' && language ? task + ' · ' + language : task
}

export function paperStudies(records: StudyRecord[] | undefined, paperId: string, total?: number) {
  return (records ?? [])
    .filter(
      (r) =>
        r.paperId === paperId &&
        r.id &&
        r.text.trim() &&
        tasks.includes(r.task) &&
        validStudyRange(r.start, r.count, total),
    )
    .sort((a, b) => b.created - a.created)
}

export function nextStudy(record: StudyTarget, total: number): StudyTarget | undefined {
  const start = endPage(record) + 1
  if (start > total) return
  const { paperId, task, language } = record
  return {
    paperId,
    task,
    start,
    count: Math.min(record.count, total - start + 1),
    ...(task === '翻译' && { language }),
  }
}

export { studySections } from './study'

export function studySource(target: StudyTarget, page?: number): Source | undefined {
  if (!page || !Number.isInteger(page) || page < target.start || page > endPage(target)) return
  return { paperId: target.paperId, page, quote: '' }
}
