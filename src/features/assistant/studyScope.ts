import { modelLabel } from './profiles'
import type { Message, Project, StudyTarget } from '../../shared/model'
import { studyPrompt, studyRecord, tasks, validStudyRange } from '../reader/study'
import { rangeLabel, taskLabel } from '../reader/studyRecords'

function valid(target: StudyTarget) {
  const { paperId, task, language, start, count } = target
  return (
    !!paperId &&
    tasks.includes(task) &&
    validStudyRange(start, count) &&
    (task !== '架构图解' || count === 1) &&
    (task === '翻译' ? !!language?.trim() && language.length <= 80 : language === undefined)
  )
}

// The native agent sees one request-local file alias. No path, hash, excerpts,
// page snapshots, project context or previous turns are part of the job.
export function studyRequest(project: Project, target: StudyTarget) {
  const paper = project.papers.findIndex((p) => p.id === target.paperId) + 1
  if (!paper || !valid(target)) throw Error('文献或研读范围已变化，请重新选择。')
  const { start, count, task, language } = target
  return {
    question: taskLabel(target) + ' · ' + rangeLabel(target),
    prompt: studyPrompt(task, language, start),
    study: target,
    file: { paper, start, count },
    isolated: true,
    anchors: [],
    webSources: [],
    selectedRuns: [],
    materialLabels: [],
  }
}

export function completedStudy(message: Message) {
  if (!message.study || message.busy || message.error || !message.answer.trim()) return
  const { coverage, study } = message
  if (
    coverage?.total !== study.count ||
    coverage.pages.length !== study.count ||
    coverage.pages.some((page, index) => page !== index)
  )
    return
  if (valid(message.study)) return message.study
}

export function keepStudy(project: Project, messageId: string) {
  const message = project.messages.find((m) => m.id === messageId)
  if (!message) return
  const target = completedStudy(message)
  if (!target) return
  const paper = project.papers.find((p) => p.id === target.paperId)
  if (!paper || paper.studies?.some((s) => s.id === messageId)) return
  const record = studyRecord(target, message.answer, message.id, modelLabel(message), message.created)
  ;(paper.studies ??= []).unshift(record)
  if (record.figure) message.answer = record.text
}
