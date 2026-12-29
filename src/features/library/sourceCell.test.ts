import { expect, it } from 'vitest'
import { createProject, type Source } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { applySuggestions, type Suggestion } from './matrixSuggestions'
import { anchorKey } from '../reader/annotations'
import { notesBySource, validNoteLink } from './sourceNotes'
import { currentCell, prepareVersion, saveCell } from './reviewHistory'
import { commitIncoming, fromSource, reviewIncoming, type IncomingCell } from './sourceCell'
import { findings, writeSurvey } from './survey'

const quote: Source = { paperId: 'paper', page: 7, start: 13, end: 17, quote: '随机分配' }
const alternate = { ...quote, page: 8 }
function fixture() {
  const p = createProject('对比')
  const paper = createPaper('paper', '本地.pdf', 1)
  p.papers = [paper, createPaper('other', '本地.pdf', 2)]
  p.notes = ['a', 'b'].map((id) => ({ id, text: '同一标题', source: { ...quote }, modified: 1 }))
  const { cells, field, form } = fromSource(paper, quote, '对照组采用随机分配')
  const incoming: IncomingCell = { projectId: p.id, field, base: cells.get(field)!, form }
  return { p, paper, incoming }
}
it('deduplicates evidence independently from explicitly chosen notes, including identical titles', () => {
  const { p, paper } = fixture()
  const groups = notesBySource([
    ...p.notes,
    { ...p.notes[0], id: 'c', source: { ...quote, start: 15, end: 19 } },
  ])
  expect(groups.get(anchorKey(quote))?.map((n) => n.id)).toEqual(['a', 'b'])
  const row: Suggestion = { text: '随机分配', source: quote, field: 'method', selected: true }
  expect(applySuggestions(p, [row, { ...row, field: 'result', noteId: 'b' }])).toBe(true)
  expect(paper.checks?.method?.noteId).toBeUndefined()
  expect(paper.checks?.result?.noteId).toBe('b')
})
it('rejects an entire extraction if the chosen note was deleted, moved or duplicated', () => {
  const { p, paper } = fixture()
  const row: Suggestion = { text: '随机分配', source: quote, field: 'method', selected: true }
  const rows: Suggestion[] = [row, { ...row, field: 'result', noteId: 'b' }]
  const note = p.notes.pop()!
  expect(applySuggestions(p, rows)).toBe(false)
  p.notes.push({ ...note, source: alternate })
  expect(applySuggestions(p, rows)).toBe(false)
  p.notes.push(note)
  expect(applySuggestions(p, rows)).toBe(false)
  expect(paper.method).toBe('')
  expect(paper.result).toBe('')
})
it('retains historical note references but checks newly picked links again after PDF navigation', () => {
  const { p, incoming } = fixture()
  const pending = { ...incoming.form, noteId: 'b' }
  expect(validNoteLink(p.notes, pending, incoming.base, incoming.base)).toBe(true)
  p.notes.pop()
  expect(validNoteLink(p.notes, pending, incoming.base, incoming.base)).toBe(false)
  expect(validNoteLink(p.notes, pending, pending, incoming.base)).toBe(true)
  expect(validNoteLink(p.notes, pending, incoming.base, pending)).toBe(true)
})
it('keeps comparison scope and the source note untouched until an explicit join and successful save', () => {
  const { p, paper, incoming } = fixture()
  p.comparisonIds = ['other']
  incoming.note = structuredClone(p.notes[1])
  incoming.form = { ...incoming.form, noteId: 'b', checked: true, selected: true }
  const snap = structuredClone(p)
  expect(reviewIncoming(p, paper, incoming).join).toBe(true)
  expect(commitIncoming(p, incoming, true, false)).toBe(false)
  expect(p).toEqual(snap)
  expect(commitIncoming(p, incoming, false, true)).toBe(true)
  expect(p.comparisonIds).toEqual(['other', 'paper'])
  expect(p.notes).toEqual(snap.notes)
  expect(findings(p)[0]).toMatchObject({ field: 'method', source: quote, noteId: 'b' })
  expect(writeSurvey(p, findings(p), 'new', '对照')).toBe(true)
  expect(p.drafts[0].blocks[0]).toMatchObject({ source: quote, noteId: 'b' })
})
it('does not apply a suspended capture to a switched project, updated note or changed destination', () => {
  const { p, paper, incoming } = fixture()
  incoming.note = structuredClone(p.notes[1])
  incoming.form.noteId = 'b'
  expect(commitIncoming({ ...p, id: 'foreign' }, incoming, true, true)).toBe(false)
  p.notes[1].text = '已手改'
  expect(commitIncoming(p, incoming, true, true)).toBe(false)
  p.notes[1].text = incoming.note.text
  paper.method = '并发修改'
  expect(commitIncoming(p, incoming, true, true)).toBe(false)
  expect(paper.method).toBe('并发修改')
  p.papers.shift()
  expect(commitIncoming(p, incoming, true, true)).toBe(false)
})
it('keeps an accepted passage and its original source while a confirmed replacement starts a new revision', () => {
  const { p, paper, incoming } = fixture()
  saveCell(paper, 'method', {
    text: '先前的方法',
    source: alternate,
    checked: true,
    selected: true,
    paragraph: '已核对的段落。',
  })
  expect(writeSurvey(p, findings(p), 'new', '对照')).toBe(true)
  const drafts = structuredClone(p.drafts)
  incoming.base = currentCell(paper, 'method')
  incoming.form.checked = true
  incoming.form.selected = true
  expect(reviewIncoming(p, paper, incoming).needsReview).toBe(true)
  expect(commitIncoming(p, incoming, false, true)).toBe(false)
  expect(currentCell(paper, 'method')).toEqual(incoming.base)
  expect(commitIncoming(p, incoming, true, true)).toBe(true)
  expect(paper.checks?.method?.history?.[0]).toEqual(incoming.base)
  expect(currentCell(paper, 'method')).toMatchObject({ source: quote, selected: true, paragraph: undefined })
  expect(p.drafts).toEqual(drafts)
})
it('requires a new selection after changing content, and accepts valid crops but no empty page markers', () => {
  const { paper, incoming } = fixture()
  const form = { ...incoming.form, text: '图中趋势', selected: true, checked: true }
  const base = { ...form, text: '旧内容' }
  const crop = { ...form, source: { ...quote, quote: '', rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 } } }
  expect(prepareVersion(paper, base, form).selected).toBe(false)
  expect(prepareVersion(paper, base, form, true).selected).toBe(true)
  expect(prepareVersion(paper, base, crop, true).selected).toBe(true)
  expect(prepareVersion(paper, base, { ...form, source: { ...quote, quote: '' } }, true).selected).toBe(false)
  expect(prepareVersion(paper, base, { ...form, checked: false }, true).selected).toBe(false)
  paper.screening = { status: 'excluded', reason: '排除文献' }
  expect(prepareVersion(paper, base, form, true).selected).toBe(false)
})
