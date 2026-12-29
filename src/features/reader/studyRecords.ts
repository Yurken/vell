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

// Never guess a page boundary from paragraph breaks or a number in prose.
// Multi-page analysis and malformed translations remain intact as one range.
export function studySections(record: StudyRecord): string[] | undefined {
  const { text, start, count, task } = record
  if (task !== '翻译') return count === 1 ? [text] : undefined
  const lines = text.trim().split(/\r\n?|\n/)
  const parts: string[] = []
  for (const line of lines) {
    const marker = /^【第\s*([1-9]\d*)\s*页】$/.exec(line.trim())
    if (marker) {
      if (Number(marker[1]) !== start + parts.length || parts.length >= count) return
      parts.push('')
    } else {
      if (/【\s*第/.test(line)) return
      if (!parts.length) return count === 1 && !/【\s*第/.test(text) ? [text] : undefined
      parts[parts.length - 1] += line + '\n'
    }
  }
  if (parts.length !== count || parts.some((part) => !part.trim())) return
  return parts.map((part) => part.trim())
}

export function studySource(target: StudyTarget, page?: number): Source | undefined {
  if (!page || !Number.isInteger(page) || page < target.start || page > endPage(target)) return
  return { paperId: target.paperId, page, quote: '' }
}
