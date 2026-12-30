import {
  blockSources,
  type Snapshot,
  type Block,
  type Draft,
  type Project,
  type Source,
} from '../../shared/model'
import { escapeTex } from './texSyntax'
import { currentContent } from './shared'
import { displayValue } from '../experiments/metricMath'
import { description, referenceKey, runKey, locationKey, runIds } from './versionEvidence'

export type Change = { label: string; before?: string; after?: string; blockId?: string }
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
    b.image && (b.embedded ? '嵌入插图 · ' : '实验插图 · ') + b.image.name + ' · ' + b.image.id.slice(0, 12),
    b.web && b.web.title + ' · ' + b.web.quote,
    b.metricSummary &&
      [
        b.metricSummary.group,
        b.metricSummary.metric,
        b.metricSummary.rule,
        displayValue(b.metricSummary, b.metricSummary.unit),
      ].join(' · '),
    ...blockSources(b).map((s) => locationText(s, refs)),
    ...runIds(b).map((id) => '实验 · ' + (runs.get(id) ?? '记录缺失')),
  ]
    .filter(Boolean)
    .join('\n')
}
const signature = (b: Block) =>
  JSON.stringify([
    b.image && [b.image.id, b.image.kind, b.image.size, b.image.name, b.embedded],
    b.web,
    locationKey(b.source),
    b.extraSources?.map(locationKey) ?? [],
    b.runId,
    b.runIds ?? [],
    b.metricSummary,
  ])
function compareEntries<T extends { id: string }>(
  before: T[] | undefined,
  after: T[],
  label: string,
  format: (r: T, side: 'old' | 'new') => string,
  signature: (r: T) => string,
  out: Change[],
) {
  // Historic copies without a bibliography cannot be compared with current records.
  if (!before) return
  const left = new Map(before.map((x) => [x.id, x]))
  const right = new Map(after.map((x) => [x.id, x]))
  for (const id of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(id),
      b = right.get(id)
    if (!a || !b || signature(a) !== signature(b))
      out.push({ label, before: a && format(a, 'old'), after: b && format(b, 'new') })
  }
}
export function changes(copy: Snapshot, project: Project, draft: Draft) {
  const now = currentContent(draft, project)
  const out: Change[] = []
  const previousFiles = new Map(copy.texProject?.files.map((f) => [f.name, f.text]))
  const files = new Map(now.texProject?.files.map((f) => [f.name, f.text]))
  for (const name of new Set([...previousFiles.keys(), ...files.keys()])) {
    if (previousFiles.get(name) !== files.get(name))
      out.push({ label: name, before: previousFiles.get(name), after: files.get(name) })
  }
  if (copy.title !== now.title) out.push({ label: '标题', before: copy.title, after: now.title })
  if (copy.tex?.head !== now.tex?.head)
    out.push({ label: 'LaTeX 导言区', before: copy.tex?.head, after: now.tex?.head })
  if (copy.tex?.tail !== now.tex?.tail)
    out.push({ label: 'LaTeX 文末', before: copy.tex?.tail, after: now.tex?.tail })
  const before = new Map(copy.blocks.map((b, i) => [b.id, { b, i }]))
  const after = new Map(now.blocks.map((b, i) => [b.id, { b, i }]))
  const oldOrder = copy.blocks.filter((b) => after.has(b.id)).map((b) => b.id)
  let index = 0
  const oldPapers = new Map(copy.papers?.map((f) => [f.id, f.title]))
  const papers = new Map(now.papers.map((f) => [f.id, f.title]))
  const oldRuns = new Map(copy.runs?.map((f) => [f.id, f.name]))
  const runs = new Map(now.runs.map((f) => [f.id, f.name]))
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
        before: sourceText(was, oldPapers, oldRuns),
        after: sourceText(b, papers, runs),
        blockId,
      })
    if (
      !!was.section !== !!b.section ||
      !!was.figure !== !!b.figure ||
      was.tex?.before !== b.tex?.before ||
      was.tex?.after !== b.tex?.after
    ) {
      const format = (x: Block) =>
        (x.section ? '标题' : '正文') +
        (x.figure ? ' · 附图' : '') +
        (x.tex ? ' ' + x.tex.before + '…' + x.tex.after : '')
      out.push({ label: '格式 · ' + label, before: format(was), after: format(b), blockId })
    }
  }
  for (const [id, { b, i }] of before)
    if (!after.has(id)) out.push({ label: '删除 · 原第 ' + (i + 1) + ' 段', before: b.text })
  compareEntries(copy.papers, now.papers, '书目', description, referenceKey, out)
  compareEntries(
    copy.runs,
    now.runs,
    '实验记录',
    (x, side) => {
      const s = x.source
      const title = s && (side === 'old' ? oldPapers : papers).get(s.paperId)
      const location = s && (title || '原文') + ' · 第 ' + s.page + ' 页'
      const range =
        s?.start !== undefined && s.end !== undefined ? '字符 ' + (s.start + 1) + '–' + s.end : undefined
      return [x.name, x.result, location, range].filter(Boolean).join(' · ')
    },
    runKey,
    out,
  )
  return out
}

export function changeReport(title: string, rows: Change[]) {
  return [
    '\\documentclass[UTF8,fontset=fandol]{ctexart}',
    '\\title{' + escapeTex(title) + ' · 修订对照}',
    '\\date{}',
    '\\begin{document}',
    '\\maketitle',
    ...rows.flatMap((item) => [
      '\\section*{' + escapeTex(item.label) + '}',
      ...(item.before !== undefined ? ['原稿\n\n' + escapeTex(item.before || '（空）')] : []),
      ...(item.after !== undefined ? ['当前稿\n\n' + escapeTex(item.after || '（空）')] : []),
    ]),
    '\\end{document}',
  ].join('\n\n')
}
