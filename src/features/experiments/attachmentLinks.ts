import type { Attachment, Project } from '../../shared/model'
import { restorePaper } from '../library/removal'
import { createPaper } from '../workspace/shared'

type Target = { projectId: string; runId: string }

// The file store owns the bytes. Only update this run's link; frozen figures and other runs
// may still refer to the same content.
export function changeAttachment(project: Project, target: Target, next?: Attachment, previous?: Attachment) {
  const run = project.id === target.projectId && project.runs.find((item) => item.id === target.runId)
  if (!run) return '未找到当前实验。'
  const files = [...(run.attachments ?? [])]
  const index = previous
    ? files.findIndex(
        (f) =>
          f.id === previous.id &&
          f.kind === previous.kind &&
          f.name === previous.name &&
          f.size === previous.size,
      )
    : -1
  if (previous && index < 0) return '附件已变更，请重新选择。'
  if (next && files.some((f) => f.id === next.id)) return '本次实验已关联相同文件。'
  if (index >= 0) {
    if (next) files.splice(index, 1, next)
    else files.splice(index, 1)
  } else if (next) files.push(next)
  if (files.length) run.attachments = files
  else delete run.attachments
  return ''
}

export function attachmentError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return /[\u4e00-\u9fff]/.test(message) ? message : fallback
}

export function libraryAction(project: Project, file: Attachment) {
  if (file.kind !== 'pdf') return
  if (project.papers.some((paper) => paper.id === file.id)) return '打开文献'
  return project.removedPapers?.some((item) => item.paper.id === file.id) ? '恢复到文献库' : '加入文献库'
}

export function linkPaper(
  project: Project,
  target: Target,
  file: Attachment,
  action: ReturnType<typeof libraryAction>,
  page = 1,
) {
  const run = project.runs.find((row) => row.id === target.runId)
  if (
    project.id !== target.projectId ||
    !action ||
    action !== libraryAction(project, file) ||
    !run?.attachments?.some(
      (f) => f.id === file.id && f.kind === file.kind && f.size === file.size && f.name === file.name,
    )
  )
    return false
  if (!restorePaper(project, file.id)) {
    const paper = createPaper(file.id, file.name, file.size)
    paper.page = page
    project.papers.unshift(paper)
    project.filter = ''
    delete project.libraryTopic
    project.libraryFilter = 'all'
  }
  return true
}
