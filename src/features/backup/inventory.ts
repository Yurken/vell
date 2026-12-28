import type { Attachment, Block, Project } from '../../shared/model'
import { MAX_IMAGE } from '../attachments/images'

export type FileEntry = { id: string; size: number; kind?: 'png' }
export function validAttachment(value: unknown): value is Attachment {
  if (!value || typeof value !== 'object') return false
  const a = value as Attachment
  return (
    (a.kind === 'png' || a.kind === 'pdf') &&
    typeof a.id === 'string' &&
    /^[a-f0-9]{64}$/.test(a.id) &&
    Number.isSafeInteger(a.size) &&
    a.size > 0 &&
    a.size <= (a.kind === 'png' ? MAX_IMAGE : 128 * 1024 ** 2) &&
    typeof a.name === 'string' &&
    !!a.name.trim() &&
    !/[/\\\p{Cc}]/u.test(a.name)
  )
}
export function collectFiles(projects: Project[]) {
  const files = new Map<string, FileEntry>()
  let version: 1 | 2 = 1
  function add({ id, size, kind }: FileEntry) {
    const was = files.get(id)
    if (was && (was.size !== size || was.kind !== kind)) throw Error('同一原件的大小或格式不一致。')
    files.set(id, kind ? { id, size, kind } : { id, size })
  }
  function attach(file: Attachment) {
    if (!validAttachment(file)) throw Error('附件信息不完整。')
    version = 2
    add({ id: file.id, size: file.size, kind: file.kind === 'png' ? 'png' : undefined })
  }
  function images(blocks: Block[]) {
    for (const b of blocks) if (b.image) attach(b.image)
  }
  for (const p of projects) {
    for (const { id, size } of [
      ...p.papers,
      ...(p.removedPapers ?? []).map((x) => x.paper),
      ...p.submissions.flatMap((s) => (s.submittedPdf ? [s.submittedPdf] : [])),
    ])
      add({ id, size })
    for (const run of p.runs) {
      const seen = new Set<string>()
      for (const f of run.attachments ?? []) {
        if (seen.has(f.id)) throw Error('同一实验中有重复附件。')
        seen.add(f.id)
        attach(f)
      }
    }
    for (const draft of p.drafts) {
      images(draft.blocks)
      for (const copy of draft.versions) images(copy.blocks)
    }
    for (const s of p.submissions) if (s.snapshot) images(s.snapshot.blocks)
  }
  for (const p of projects)
    for (const d of p.drafts) {
      for (const b of [d.lastRewrite?.before, d.lastRewrite?.after, d.lastInsert?.replaced]) {
        if (!b?.image) continue
        const file = files.get(b.image.id)
        if (file?.kind !== 'png' || file.size !== b.image.size) throw Error('编辑记录缺少插图。')
      }
    }
  return { version: version as 1 | 2, files: [...files.values()] }
}
export const inventory = (projects: Project[]) => collectFiles(projects).files
