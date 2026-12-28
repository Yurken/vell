import { it, expect, describe } from 'vitest'
import { createProject, currentDraft } from '../../shared/model'
import { createPaper, newNote } from '../workspace/shared'
import {
  changes,
  currentCell,
  evidenceChanged,
  mustConfirm,
  prepareVersion,
  relatedBlocks,
  saveCell,
  updateCell,
  validEvidence,
} from './reviewHistory'
import { findings, updateReview, writeSurvey } from './survey'
import { pairPdf } from './records'

function setup() {
  const p = createProject('研究问题')
  const paper = createPaper('doc', 'paper.pdf', 350)
  const source = { paperId: 'doc', page: 7, quote: '范围', start: 10, end: 12 }
  const other = { ...source, page: 8, quote: '样本' }
  const note = newNote('笔记', source)
  p.papers.push(paper)
  p.notes.push(note)
  return { p, paper, source, other, note }
}

describe('对比表修订与证据', () => {
  it('仅页码的旧出处继续保留，不能作为已核对的证据写入综述', () => {
    const { paper, p } = setup()
    const location = { paperId: 'doc', page: 3, quote: '' }
    saveCell(paper, 'method', { text: '页码备注', source: location, checked: true, selected: true })
    expect(paper.evidence?.method).toEqual(location)
    expect(paper.checks?.method?.checked).toBe(false)
    expect(findings(p)).toEqual([])
  })
  it('旧工作区无 checks 可恢复，补全文献只替换书目信息', () => {
    const { p, paper, source, other } = setup()
    paper.method = '旧写法'
    paper.evidence = { method: source }
    updateCell(paper, 'method', '当前写法', other, true)
    const original = paper.checks!.method!.history![0]
    expect(original).toMatchObject({ text: '旧写法', source, checked: false })
    source.page = 99
    expect(original.source?.page).toBe(7)
    p.candidates = [
      { id: 'meta', authors: 'Lin', abstract: '内容', title: '新题名', tags: '', doi: '', year: '2020' },
    ]
    expect(pairPdf(p, 'meta', { id: paper.id, name: 'same.pdf', size: 350 })).toBe('')
    expect(paper.checks?.method?.history?.[0]).toEqual(original)
    expect(saveCell(paper, 'method', prepareVersion(paper, original, original))).toBe(true)
    expect(paper.method).toBe('旧写法')
    expect(paper.evidence.method?.page).toBe(7)
    expect(paper.checks?.method?.history?.[0].text).toBe('当前写法')
  })
  it('保存原句、摘录、核对与综述草稿，切换依据后独立撤回一格', () => {
    const { p, paper, source, other, note } = setup()
    const first = {
      text: '原方法',
      source,
      noteId: note.id,
      checked: true,
      selected: true,
      paragraph: '保留手稿',
    }
    saveCell(paper, 'method', first)
    updateCell(paper, 'dataset', '样本量', other, true)
    const before = currentCell(paper, 'method')
    const revised = prepareVersion(paper, before, {
      ...before,
      source: other,
      noteId: 'other',
      checked: false,
    })
    expect(mustConfirm(before, revised)).toBe(true)
    expect(changes(before, revised)).toEqual(['出处', '摘录', '综述段落', '核对状态', '选入综述'])
    saveCell(paper, 'method', revised)
    expect(findings(p)).toEqual([])
    expect(paper.checks?.method?.history?.[0]).toMatchObject(first)
    const restored = paper.checks!.method!.history![0]
    expect(saveCell(paper, 'method', prepareVersion(paper, restored, restored))).toBe(true)
    expect(findings(p)[0]).toMatchObject({ text: '保留手稿', source, noteId: note.id })
    expect(paper.dataset).toBe('样本量')
    expect(saveCell(paper, 'method', restored)).toBe(false)
    expect(paper.checks!.method!.history![0].source?.page).toBe(8)
  })
  it('核对状态有历史，连续修改段落合并记录，撤回可恢复空白项', () => {
    const { p, paper, source } = setup()
    updateCell(paper, 'result', '初稿', source)
    updateCell(paper, 'result', '初稿', source, true)
    updateReview(p, paper.id, 'result', { selected: true })
    updateReview(p, paper.id, 'result', { paragraph: '一' })
    updateReview(p, paper.id, 'result', { paragraph: '一二' }, false)
    updateReview(p, paper.id, 'result', { paragraph: undefined })
    const history = paper.checks!.result!.history!
    expect(history.map((v) => v.text)).toEqual(['初稿', '初稿', '初稿', ''])
    expect(history[0].paragraph).toBe('一二')
    expect(history[2].checked).toBe(false)
    saveCell(paper, 'result', history[3])
    expect(paper.result).toBe('')
    expect(paper.evidence?.result).toBeUndefined()
    expect(findings(p)).toEqual([])
  })
  it('同一来源的其他单元格或旧稿分开标示，原稿和快照不随表格修改', () => {
    const { p, paper, source, other, note } = setup()
    for (const field of ['method', 'result'] as const)
      saveCell(paper, field, { text: '内容', source, checked: true, selected: true, noteId: note.id })
    expect(writeSurvey(p, findings(p), 'new', '研究综述')).toBe(true)
    const d = currentDraft(p)
    expect(d.blocks[0]).toMatchObject({
      matrixCell: { paperId: 'doc', field: 'method' },
      noteId: note.id,
      source,
    })
    d.blocks.push({ id: 'legacy', text: '旧稿', source })
    d.versions.push({
      id: 'old',
      created: 10,
      title: '旧稿',
      label: '第一版',
      blocks: structuredClone(d.blocks),
    })
    updateCell(paper, 'method', '已改', other)
    const impact = relatedBlocks(p, paper.id, 'method', source)
    expect(impact.direct).toEqual(['研究综述 · 第 1 段', '研究综述 · 第一版 · 第 1 段'])
    expect(impact.same[0]).toBe('研究综述 · 第 2、3 段')
    expect(d.blocks[0].source?.page).toBe(7)
    expect(d.versions[0].blocks[0].source?.page).toBe(7)
  })
  it('同页重句和图表按精确位置区分，不接纳无效引文', () => {
    const { paper, source } = setup()
    const area = { ...source, rect: { x: 0, y: 0, w: 0.5, h: 0.5 } }
    expect(validEvidence(paper.id, area)).toBe(true)
    expect(validEvidence(paper.id, { ...area, rect: { ...area.rect, w: 2 } })).toBe(false)
    expect(validEvidence('other', source)).toBe(false)
    const item = { text: '范围', source }
    expect(evidenceChanged(item, { ...item, source: { ...source, start: 12, end: 14 } })).toBe(true)
    expect(
      evidenceChanged(
        { ...item, source: area },
        { ...item, source: { ...area, rect: { ...area.rect, x: 0.1 } } },
      ),
    ).toBe(true)
    expect(evidenceChanged(item, { ...item, noteId: 'new' })).toBe(true)
    expect(() => saveCell(paper, 'dataset', { ...item, source: { ...source, paperId: 'wrong' } })).toThrow(
      '不匹配',
    )
  })
})
