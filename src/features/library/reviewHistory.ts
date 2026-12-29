import { blockSources, type Block, type Paper, type Project, type Source } from '../../shared/model'
import { anchorKey, areaRect } from '../reader/annotations'
import type { Column } from './shared'
import type { CellVersion } from './types'

export function sameAnchor(a?: Source, b?: Source) {
  return !a || !b ? a === b : anchorKey(a) === anchorKey(b)
}

export function validLocation(id: string, source?: Source) {
  return !!(
    source &&
    source.paperId === id &&
    Number.isInteger(source.page) &&
    source.page > 0 &&
    (!source.rect || areaRect(source.rect, 1, 1))
  )
}

export function validEvidence(id: string, source?: Source) {
  return validLocation(id, source) && !!(source?.rect || source?.quote.trim())
}

export function currentCell(paper: Paper, field: Column): CellVersion {
  const check = paper.checks?.[field]
  return {
    text: paper[field],
    modified: check?.modified,
    source: paper.evidence?.[field],
    checked: !!check?.checked,
    selected: !!check?.selected,
    paragraph: check?.paragraph,
    noteId: check?.noteId,
  }
}

export function evidenceChanged(a: CellVersion, b: CellVersion) {
  return !sameAnchor(a.source, b.source) || a.noteId !== b.noteId
}

export function changes(before: CellVersion, after: CellVersion) {
  return [
    before.text !== after.text && '内容',
    !sameAnchor(before.source, after.source) && '出处',
    before.noteId !== after.noteId && '摘录',
    before.paragraph !== after.paragraph && '综述段落',
    !!before.checked !== !!after.checked && '核对状态',
    !!before.selected !== !!after.selected && '选入综述',
  ].filter(Boolean) as string[]
}

export function prepareVersion(
  paper: Paper,
  base: CellVersion,
  form: CellVersion,
  include?: boolean,
): CellVersion {
  const text = form.text.trim()
  const source = text ? form.source : undefined
  const changed = base.text !== text || evidenceChanged(base, form)
  const checked = !!(
    text &&
    form.checked &&
    validEvidence(paper.id, source) &&
    paper.screening?.status !== 'excluded'
  )
  return {
    text,
    source,
    noteId: source ? form.noteId : undefined,
    checked,
    selected: checked && (include ?? (!changed && !!form.selected)),
    paragraph: changed ? undefined : form.paragraph,
  }
}

export function saveCell(paper: Paper, field: Column, version: CellVersion) {
  if (version.source && version.source.paperId !== paper.id) throw new Error('摘录与当前文献不匹配')
  const previous = currentCell(paper, field)
  if (!changes(previous, version).length) return false
  const history = paper.checks?.[field]?.history ?? []
  const { source, text, noteId, selected, checked, paragraph } = version
  const reviewed = !!(
    text &&
    checked &&
    validEvidence(paper.id, source) &&
    paper.screening?.status !== 'excluded'
  )
  paper.checks ??= {}
  paper.checks[field] = {
    modified: Date.now(),
    checked: reviewed,
    selected: reviewed && !!selected,
    paragraph,
    noteId,
    history: [structuredClone(previous), ...history],
  }
  paper[field] = text
  paper.evidence ??= {}
  if (source && text) paper.evidence[field] = structuredClone(source)
  else delete paper.evidence[field]
  return true
}

export function updateCell(paper: Paper, field: Column, text: string, source?: Source, checked = false) {
  const base = currentCell(paper, field)
  const noteId = sameAnchor(source, base.source) ? base.noteId : undefined
  return saveCell(paper, field, prepareVersion(paper, base, { ...base, text, source, checked, noteId }))
}

// A preview textarea can emit many changes. Take one snapshot per editing
// session; pressing "恢复表格内容" starts another independent revision.
export function saveParagraph(
  paper: Paper,
  field: Column,
  paragraph: string | undefined,
  checkpoint: boolean,
) {
  const cell = paper.checks?.[field]
  if (!cell || paragraph === cell.paragraph) return
  if (checkpoint) (cell.history ??= []).unshift(structuredClone(currentCell(paper, field)))
  cell.paragraph = paragraph
  cell.modified = Date.now()
}

export function relatedBlocks(project: Project, paperId: string, field: Column, source?: Source) {
  const direct: string[] = [],
    same: string[] = []
  function collect(label: string, blocks: Block[]) {
    const exact: number[] = [],
      shared: number[] = []
    for (const [i, b] of blocks.entries()) {
      if (b.matrixCell?.paperId === paperId && b.matrixCell.field === field) exact.push(i + 1)
      else if (source && blockSources(b).some((s) => sameAnchor(source, s))) shared.push(i + 1)
    }
    if (exact.length) direct.push(label + ' · 第 ' + exact.join('、') + ' 段')
    if (shared.length) same.push(label + ' · 第 ' + shared.join('、') + ' 段')
  }
  for (const d of project.drafts) {
    collect(d.title, d.blocks)
    for (const v of d.versions)
      collect(d.title + ' · ' + (v.label || new Date(v.created).toLocaleString('zh-CN')), v.blocks)
  }
  for (const sub of project.submissions)
    if (sub.snapshot) collect(sub.venue + ' · 送审稿', sub.snapshot.blocks)
  return { direct, same }
}

export function mustConfirm(before: CellVersion, next: CellVersion) {
  return !!(
    (before.source && evidenceChanged(before, next)) ||
    (before.selected && !next.selected) ||
    (before.paragraph !== undefined && before.paragraph !== next.paragraph)
  )
}
