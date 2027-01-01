import { expect, test } from 'vitest'
import {
  createProject,
  currentDraft,
  newBlock,
  newDraft,
  type AnnotationLink,
  type Source,
} from '../../shared/model'
import { annotationText } from '../reader/captions'
import { findAnnotations } from '../search/annotationSearch'
import { vectorCorpus, type Passage } from '../search/corpus'
import { literalPassages } from '../search/transfer'
import { createPaper, newNote } from '../workspace/shared'
import { annotationUses, linkForHit, traceAnnotation } from './trace'

function sample() {
  const p = createProject('标注采纳')
  const a = createPaper('a:x', '同名.pdf', 123)
  const b = createPaper('a', '同名.pdf', 123)
  const original: Source = {
    paperId: a.id,
    page: 2,
    start: 15,
    end: 21,
    quote: '图 1 对照',
    rect: { x: 0.1, y: 0.2, w: 0.5, h: 0.4 },
  }
  const mark = { id: 'y', source: structuredClone(original), note: '备注 73%' }
  a.annotations = [mark]
  b.annotations = [
    { ...mark, id: 'x:y', note: '同名对象', source: { ...original, paperId: b.id } },
    { ...mark, source: { ...original, paperId: b.id } },
  ]
  p.papers = [a, b]
  const link = (field: AnnotationLink['field'], text: string): AnnotationLink => ({
    id: mark.id,
    paperId: a.id,
    field,
    text,
  })
  const from = (annotation?: AnnotationLink) => traceAnnotation(p, { source: original, annotation })
  return { p, a, b, mark, original, link, from }
}

function adoption(item: Passage) {
  return linkForHit(item.hit, item.material.text, item.id)
}

test('检索切分避开编号时，标注已有选段仍按原始坐标回查', () => {
  const { a, p, mark, from, link } = sample()
  mark.note = '文'.repeat(454) + 'TKG-420 原始标注'
  const original = { ...link('note', mark.note.slice(0, 460)), start: 0 }
  expect(from(original)).toMatchObject({ status: 'same', text: original.text })
  const rows = vectorCorpus(p, 'papers', [], a.id).filter((r) => r.hit.annotationField === 'note')
  expect(rows[1].material.text).toBe('TKG-420 原始标注')
  expect(from({ ...original, text: original.text.slice(0, -1) })).toMatchObject({ status: 'partial' })
  for (const row of rows) expect(from(adoption(row))).toMatchObject({ status: 'same' })
})

test('原文、备注与带题注的摘录各自核对，不受用户在文稿的改写影响', () => {
  const { p, mark, original, link, from } = sample()
  expect(from()).toBeUndefined()
  const note = link('note', mark.note)
  const quote = link('quote', original.quote)
  const excerpt = link('excerpt', annotationText(mark))
  expect(excerpt.text).toBe('图 1 对照\n\n备注 73%')
  const block = { ...newBlock('作者改写的表述'), source: original, annotation: note }
  expect(traceAnnotation(p, block)).toEqual({ status: 'same', source: original, text: mark.note })
  mark.note = '手动校正为 75%'
  expect(from(note)).toEqual({ status: 'changed', source: original, text: mark.note })
  expect(from(quote)).toEqual({ status: 'same', source: original, text: original.quote })
  expect(from(excerpt)).toEqual({
    status: 'changed',
    source: original,
    text: original.quote + '\n\n' + mark.note,
  })
  mark.note = '   '
  expect(from(note)).toEqual({ status: 'missing' })
  expect(from(quote)?.status).toBe('same')
  expect(block.text).toBe('作者改写的表述')
  expect(block.annotation.text).toBe('备注 73%')
})

test('空框可以作为纯图采用，框内新增备注才给出可更新文字，不把识别结果放进原句', () => {
  const { p, a, mark, original, link } = sample()
  const source = { paperId: a.id, page: 3, rect: original.rect, quote: '' }
  mark.source = { ...source }
  mark.note = ''
  const target = { source, annotation: link('excerpt', '') }
  expect(traceAnnotation(p, target)).toEqual({ status: 'same', source, text: '' })
  mark.note = '校正文字 72%'
  expect(traceAnnotation(p, target)).toEqual({ status: 'changed', source, text: mark.note })
  expect(target.source.quote).toBe('')
  expect(traceAnnotation(p, { source, annotation: link('quote', '其他文字') })).toEqual({ status: 'missing' })
})

test('页码、坐标、选区、题注或框类型变更时只返回当前位置，不提出覆盖文字', () => {
  const { mark, original, link, from } = sample()
  const adopted = link('note', mark.note)
  mark.note = '新位置备注'
  for (const patch of [
    { page: 3 },
    { start: 14 },
    { end: 25 },
    { quote: '新题注' },
    { rect: { ...original.rect!, x: 0.2 } },
    { textRegion: true },
  ]) {
    mark.source = { ...original, ...patch }
    expect(from(adopted)).toEqual({ status: 'moved', source: mark.source })
  }
  mark.source = { ...original, rect: { x: 1, y: 1, w: 1, h: 1 } }
  expect(from(adopted)).toEqual({ status: 'missing' })
})

test('只按文献和标注的唯一组合查找，删除、重复或借用别篇锚点均不回退同名标注', () => {
  const { p, a, b, mark, link, from } = sample()
  const target = link('note', mark.note)
  expect(from(target)?.status).toBe('same')
  expect(from({ ...target, paperId: b.id })).toEqual({ status: 'missing' })
  expect(annotationUses(p, b.id, mark.id)).toEqual([])
  a.annotations = [mark, { ...mark }]
  expect(from(target)).toEqual({ status: 'missing' })
  a.annotations = [mark]
  p.papers.push({ ...a })
  expect(from(target)).toEqual({ status: 'missing' })
  p.papers.pop()
  mark.source.paperId = b.id
  expect(from(target)).toEqual({ status: 'missing' })
  a.annotations = []
  expect(from(target)).toEqual({ status: 'missing' })
  p.papers = [b]
  expect(from(target)).toEqual({ status: 'missing' })
})

test('普通和高级检索采用相同的完整字段，冒号 ID 不串联，拒绝伪造字段、错页和畸形偏移', () => {
  const { p, a, b, link, from } = sample()
  const hits = findAnnotations(a, '备注')
  const literal = literalPassages(p, hits, '备注')[0].item!
  const advanced = vectorCorpus(p, 'papers', [], a.id)
  const note = advanced.find((item) => item.hit.annotationField === 'note')!
  const quote = advanced.find((item) => item.hit.annotationField === 'quote')!
  expect(adoption(literal)).toEqual(link('note', literal.material.text))
  expect(adoption(note)).toEqual(adoption(literal))
  expect(adoption(quote)).toEqual(link('quote', quote.material.text))
  expect(from(adoption(quote))?.status).toBe('same')
  const other = vectorCorpus(p, 'papers', [], b.id)[0]
  expect(linkForHit(note.hit, note.material.text, other.id)).toBeUndefined()
  expect(linkForHit(quote.hit, note.material.text, quote.id)).toBeUndefined()
  expect(linkForHit({ ...note.hit, tab: 'notes' }, note.material.text, note.id)).toBeUndefined()
  expect(linkForHit({ ...note.hit, annotationField: 'quote' }, note.material.text, note.id)).toBeUndefined()
  for (const suffix of [':', ':-1', ':2.3', ':01', ':NaN', ':0:3', ':9007199254740992']) {
    expect(linkForHit(note.hit, note.material.text, note.id + suffix), suffix).toBeUndefined()
  }
})

test('长备注只保存命中的片段，首段起点零有效，旧片段被替换或不再完整时只提示局部差异', () => {
  const { p, a, mark, from } = sample()
  mark.note = '最初一段' + '前'.repeat(455) + '🎯' + '次'.repeat(450) + '后'.repeat(700) + '结尾私有文字'
  const [head, next] = vectorCorpus(p, 'papers', [], a.id).filter((row) => row.hit.annotationField === 'note')
  const first = adoption(head)!,
    chosen = adoption(next)!
  expect(first.start).toBe(0)
  expect(chosen.start).toBe(459)
  expect(chosen.text.startsWith('🎯')).toBe(true)
  expect(JSON.stringify(chosen)).not.toMatch(/最初一段|结尾私有文字/)
  expect(from(chosen)?.text).toBe(chosen.text)
  mark.note = mark.note.replace('次', '改')
  expect(from(chosen)).toEqual({ status: 'partial' })
  expect(from(first)?.status).toBe('same')
  expect(from({ ...first, text: first.text.slice(0, -2) })).toEqual({ status: 'partial' })
  mark.note = ''
  expect(from(first)).toEqual({ status: 'partial' })
})

test('长引文的分段偏移与 PDF 选区偏移分开，片段无法扩为整篇或替换原句', () => {
  const { p, a, mark } = sample()
  const text = '前'.repeat(460) + '被采用的一句'
  mark.source = { paperId: a.id, page: 9, start: 891, end: 891 + text.length, quote: text }
  const chosen = vectorCorpus(p, 'all', [], a.id).find((row) => row.material.text === '被采用的一句')!
  const annotation = adoption(chosen)!
  expect(annotation).toMatchObject({ field: 'quote', start: 460, text: '被采用的一句' })
  expect(chosen.material.source?.start).toBe(891)
  expect(traceAnnotation(p, { source: chosen.material.source, annotation })?.text).toBe('被采用的一句')
  expect(linkForHit(chosen.hit, text, chosen.id)).toBeUndefined()
})

test('反向定位只列出存续笔记与工作文稿，不回写已删笔记、版本、送审稿或同位置的普通引用', () => {
  const { p, a, b, mark, original, link } = sample()
  const annotation = link('note', mark.note)
  const note = { ...newNote('# 观测笔记\n我自己的内容'), annotation, source: original }
  p.notes = [newNote('别处'), note]
  p.deletedNotes = [{ note: { ...note, id: 'deleted' }, deleted: 1, position: 2 }]
  const draft = currentDraft(p)
  const first = { ...newBlock('手动改写'), annotation, source: original }
  const second = { ...newBlock('仍是原句'), annotation: link('quote', original.quote), source: original }
  draft.blocks = [
    { ...newBlock('普通引用'), source: original },
    first,
    { ...first, id: 'heading', section: true },
  ]
  const other = newDraft('另一稿')
  other.blocks = [second]
  p.drafts.push(other)
  const snapshot = { id: 'saved', created: 1, title: draft.title, blocks: [{ ...first, id: 'old' }] }
  draft.versions = [snapshot]
  p.submissions = [
    { id: 'sent', draftId: draft.id, venue: '会议', status: '已投稿', comments: [], deadline: '', snapshot },
  ]
  mark.note = '更新'
  const before = structuredClone(p)
  expect(annotationUses(p, a.id, mark.id)).toEqual([
    { noteId: note.id, title: '观测笔记', index: 1, status: 'changed' },
    { draftId: draft.id, blockId: first.id, title: draft.title, index: 1, status: 'changed' },
    { draftId: other.id, blockId: second.id, title: other.title, index: 0, status: 'same' },
  ])
  expect(annotationUses(p, b.id, mark.id)).toEqual([])
  expect(p).toEqual(before)
})
