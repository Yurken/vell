import type { Attachment, Project } from '../../shared/model'
import { key, type Legacy, type Row } from './legacyShared'
import { validAttachment } from './inventory'

const reasons = new Map(
  Object.entries({
    orphan: '缺少所属实验',
    outside: '不在受管目录或为链接',
    missing: '文件缺失或不可读',
    unsupported: '不支持的格式',
    large: '文件超过上限',
    invalid: '文件校验失败',
    limit: '超出本次导入上限',
  }),
)
export type AttachmentReview = { experiment: string; name: string; status: string; skipped: boolean }
function fileName(row: Row, ext: string, index: number) {
  const original = row.attachmentName?.split(/[/\\]/u).at(-1)
  const title = row.label?.trim() || original || '附件 ' + (index + 1)
  const stem = title
    .replace(/[/\\:*?"<>|\p{Cc}]/gu, '-')
    .replace(/\.(png|jpg|jpeg|webp|gif|pdf)$/iu, '')
    .trim()
  return (
    Array.from(stem || '附件 ' + (index + 1))
      .slice(0, 150)
      .join('') + (ext ? '.' + ext : '')
  )
}
export function importAttachments(project: Project, rows: Legacy['rows'], total: number, issues: string[]) {
  const report: AttachmentReview[] = []
  const records = rows.experiment_attachments ?? []
  const runs = new Map(project.runs.map((run) => [run.id, run]))
  let added = 0,
    duplicates = 0
  for (const [i, row] of records.entries()) {
    const run = runs.get(key('run', { id: row.experiment_id ?? '' }))
    const kind = row.attachmentKind
    const name = fileName(row, kind === 'png' || kind === 'pdf' ? kind : '', i)
    const file = { name, size: Number(row.attachmentSize), id: row.attachmentId, kind }
    const item: AttachmentReview = { name, experiment: run?.name ?? '未关联', status: '', skipped: true }
    if (!run) item.status = '缺少所属实验'
    else if (row.attachmentIssue) item.status = reasons.get(row.attachmentIssue) ?? '无法读取'
    else if (!validAttachment(file)) item.status = '附件信息不完整'
    else if (run.attachments?.some((f) => f.id === file.id)) {
      item.status = '与同一实验的附件重复'
      duplicates++
    } else {
      const entries: Attachment[] = run.attachments ?? []
      entries.push(file)
      run.attachments = entries
      item.status = '可导入'
      item.skipped = false
      added++
    }
    report.push(item)
  }
  const left = Math.max(total, records.length) - added - duplicates
  if (left) issues.push(left + ' 份实验附件留在旧库。')
  if (duplicates) issues.push(duplicates + ' 份重复附件合并到同一实验。')
  return { report, added }
}
