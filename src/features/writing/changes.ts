import {
  blockSources,
  type Snapshot,
  type Block,
  type Draft,
  type Project,
  type Source,
} from '../../shared/model'
import { currentContent } from './shared'

export type Change = { label: string; before?: string; after?: string; blockId?: string }
type Ref = NonNullable<Snapshot['papers']>[number]
const describe = (p: Ref) =>
  [p.title, p.authors, p.venue, p.year, p.doi, p.bibKey, p.url, p.accessed].filter(Boolean).join(' · ')
function locationText(s: Source, refs: Map<string, string>) {
  const region = !s.textRegion && s.rect
  const location = region
    ? ' · 框选区域 ' +
      [region.x, region.y, region.w, region.h].map((n) => Math.round(n * 100) + '%').join(' / ')
    : s?.quote
      ? ' · ' + s.quote
      : ''
  return (refs.get(s.paperId) ?? '原文') + ' · 第 ' + s.page + ' 页' + location
}
function sourceText(b: Block, refs: Map<string, string>, runs: Map<string, string>) {
  return [
    b.image && '实验插图 · ' + b.image.name + ' · ' + b.image.id.slice(0, 12),
    b.web && b.web.title + ' · ' + b.web.quote,
    ...blockSources(b).map((s) => locationText(s, refs)),
    ...[...(b.runId ? [b.runId] : []), ...(b.runIds ?? [])].map(
      (id) => '实验 · ' + (runs.get(id) ?? '记录缺失'),
    ),
  ]
    .filter(Boolean)
    .join('\n')
}
const signature = (b: Block) =>
  JSON.stringify([
    b.image && [b.image.id, b.image.kind, b.image.size, b.image.name],
    b.web,
    b.extraSources ?? [],
    b.source?.paperId,
    b.source?.page,
    b.source?.quote,
    b.source?.start,
    b.source?.end,
    b.source?.rect?.x,
    b.source?.rect?.y,
    b.source?.rect?.w,
    b.source?.rect?.h,
    b.runId,
    b.runIds ?? [],
  ])
function compareEntries<T extends { id: string }>(
  before: T[] | undefined,
  after: T[],
  label: string,
  format: (r: T) => string,
  out: Change[],
) {
  // Historic copies without a bibliography cannot be compared with current records.
  if (!before) return
  const left = new Map(before.map((x) => [x.id, format(x)]))
  const right = new Map(after.map((x) => [x.id, format(x)]))
  for (const id of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(id),
      b = right.get(id)
    if (a !== b) out.push({ label, before: a, after: b })
  }
}
export function changes(copy: Snapshot, project: Project, draft: Draft) {
  const now = currentContent(draft, project)
  const out: Change[] = []
  if (copy.title !== now.title) out.push({ label: '标题', before: copy.title, after: now.title })
  const before = new Map(copy.blocks.map((b, i) => [b.id, { b, i }]))
  const after = new Map(now.blocks.map((b, i) => [b.id, { b, i }]))
  const oldOrder = copy.blocks.filter((b) => after.has(b.id)).map((b) => b.id)
  let index = 0
  const papers = new Map([...(copy.papers ?? []), ...now.papers].map((f) => [f.id, f.title]))
  const runs = new Map([...(copy.runs ?? []), ...now.runs].map((f) => [f.id, f.name]))
  for (const [blockId, { b, i }] of after) {
    const older = before.get(blockId)
    const label = '第 ' + (i + 1) + ' 段'
    if (!older) {
      out.push({ label: '新增 · ' + label, after: b.text, blockId })
      continue
    }
    const was = older.b
    if (oldOrder[index++] !== blockId)
      out.push({ label: '调整顺序', before: '第 ' + (older.i + 1) + ' 段', after: label, blockId })
    if (was.text !== b.text) out.push({ label, before: was.text, after: b.text, blockId })
    if (signature(was) !== signature(b))
      out.push({
        label: '出处 · ' + label,
        before: sourceText(was, papers, runs),
        after: sourceText(b, papers, runs),
        blockId,
      })
    if (!!was.section !== !!b.section || !!was.figure !== !!b.figure) {
      const format = (x: Block) => (x.section ? '标题' : '正文') + (x.figure ? ' · 附图' : '')
      out.push({ label: '格式 · ' + label, before: format(was), after: format(b), blockId })
    }
  }
  for (const [id, { b, i }] of before)
    if (!after.has(id)) out.push({ label: '删除 · 原第 ' + (i + 1) + ' 段', before: b.text })
  compareEntries(copy.papers, now.papers, '书目', describe, out)
  compareEntries(copy.runs, now.runs, '实验记录', (x) => [x.name, x.result].join(' · '), out)
  return out
}

export function changeReport(title: string, rows: Change[]) {
  return [
    '# ' + title + ' · 修订对照',
    ...rows.flatMap((item) => [
      '## ' + item.label,
      ...(item.before !== undefined ? ['原稿\n\n' + (item.before || '（空）')] : []),
      ...(item.after !== undefined ? ['当前稿\n\n' + (item.after || '（空）')] : []),
    ]),
  ].join('\n\n')
}
