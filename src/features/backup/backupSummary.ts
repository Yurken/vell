import type { Project } from '../../shared/model'
export function size(bytes: number) {
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MiB' : Math.ceil(bytes / 1024) + ' KiB'
}

export function summary(p: Project, migration: boolean) {
  const drafts = migration ? p.drafts.filter((d) => d.id.startsWith('xy-')).length : p.drafts.length
  const files = migration
    ? [
        `${p.topics?.length ?? 0} 个主题`,
        `${p.papers.length} 份 PDF`,
        `${p.candidates?.length ?? 0} 条候选书目`,
      ]
    : [`${p.papers.length} 篇文献`, `${p.submissions.filter((s) => s.submittedPdf).length} 份送审 PDF`]
  const attachments = p.runs.reduce((n, r) => n + (r.attachments?.length ?? 0), 0)
  return [
    ...files,
    ...(attachments ? [attachments + ' 个实验附件'] : []),
    `${p.notes.length} 条笔记`,
    ...(p.mindMaps?.length ? [p.mindMaps.length + ' 张思维导图'] : []),
    ...(p.plots?.length ? [p.plots.length + ' 张图'] : []),
    `${drafts} 篇文稿`,
    `${p.runs.length} 条实验`,
    `${p.submissions.length} 次投稿`,
  ].join(' · ')
}
