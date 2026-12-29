import type { Block, Note, Project, Snapshot } from '../../shared/model'
import { snapshot } from '../writing/shared'
import type { Hit } from '../workspace/shared'

export type Use = {
  projectId: string
  draftId: string
  title: string
  index: number
  block: Block
  status: string
  version?: Snapshot
  submissionId?: string
}
export function usesOf(p: Project, n: Note) {
  const results: Use[] = []
  function add(draftId: string, title: string, blocks: Block[], version?: Snapshot, submissionId?: string) {
    for (const [index, block] of blocks.entries()) {
      if (block.noteId !== n.id) continue
      const status = submissionId
        ? '送审稿'
        : version
          ? '历史版本'
          : block.text.trim() === n.text.trim()
            ? '内容一致'
            : block.noteAt === undefined
              ? '内容有差异'
              : block.noteAt < n.modified
                ? '笔记已更新'
                : '段落有改写'
      results.push({ projectId: p.id, draftId, title, block, index, status, version, submissionId })
    }
  }
  for (const d of p.drafts) add(d.id, d.title, d.blocks)
  for (const s of p.submissions)
    if (s.snapshot)
      add(s.draftId, s.venue + ' · 第 ' + (s.round ?? 1) + ' 轮', s.snapshot.blocks, s.snapshot, s.id)
  for (const d of p.drafts)
    for (const v of d.versions)
      add(d.id, [v.title, v.label || new Date(v.created).toLocaleString('zh-CN')].join(' · '), v.blocks, v)
  return results
}

export function location(row: Use): Hit {
  if (row.submissionId)
    return {
      title: row.title,
      category: '送审稿',
      tab: 'submission',
      review: { submissionId: row.submissionId },
      submitted: true,
      submittedBlockId: row.block.id,
    }
  return {
    title: row.title,
    category: '文稿',
    tab: 'write',
    draftId: row.draftId,
    passage: { blockId: row.block.id, offset: 0, length: 0 },
  }
}
export function revise(p: Project, n: Note, row: Use, value: string) {
  if (p.id !== row.projectId || row.version || row.submissionId) return '仅能修改当前项目中的文稿。'
  const current = p.notes.find((note) => note.id === n.id)
  if (!current || current.modified !== n.modified || current.text !== n.text)
    return '笔记内容已变化，请重新核对。'
  const d = p.drafts.find((q) => q.id === row.draftId)
  const b = d?.blocks[row.index]
  if (!d || !b || b.noteId !== n.id || JSON.stringify(b) !== JSON.stringify(row.block))
    return '目标段落已变化，请重新核对。'
  if (!value.trim() || value === b.text) return '请输入修订内容。'
  snapshot(d, p)
  d.versions[0].label = '笔记修订前'
  const before = structuredClone(b)
  b.text = value
  b.noteAt = n.modified
  if (
    b.annotation &&
    current.annotation?.id === b.annotation.id &&
    current.annotation.paperId === b.annotation.paperId
  )
    b.annotation = structuredClone(current.annotation)
  d.lastRewrite = { before, after: structuredClone(b) }
  if (d.lastInsert?.id === b.id || d.lastInsert?.batch?.some((entry) => entry.id === b.id))
    delete d.lastInsert
  d.cursor = { blockId: b.id, offset: 0 }
}
