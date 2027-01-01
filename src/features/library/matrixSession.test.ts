import { expect, it } from 'vitest'
import { createProject, type Message, type Source } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { matrixRequest } from './matrixRequest'
import { suggestions } from './matrixSuggestions'
import {
  comparisonPapers,
  inBounds,
  messageEvidence,
  previousCapture,
  rememberCapture,
  restoreCapture,
} from './matrixSession'

const a: Source = { paperId: 'a', page: 7, quote: '甲篇原句', start: 2, end: 6 }
const b: Source = { paperId: 'b', page: 8, quote: '乙篇原句' }
function fixture() {
  const p = createProject('例')
  p.papers = [createPaper('a', '同名.pdf', 50), createPaper('b', '同名.pdf', 60)]
  return p
}
function failed(sources: Source[] = [a, b]): Message {
  const { prompt, materials } = matrixRequest(sources)
  return {
    id: 'm',
    question: prompt,
    error: '连接中断',
    answer: 'E1｜方法｜不应写入｜甲篇原句',
    matrix: true,
    materialLabels: materials.map((m) => m.label),
    ...(sources.length === 1 ? { source: sources[0] } : { materialSources: sources }),
  }
}
it('resets permissions between sessions and never attaches drafts to persisted project data', () => {
  const p = fixture()
  const before = structuredClone(p)
  const draft = restoreCapture(p.papers, [a, b])
  rememberCapture(p, draft)
  expect(p).toEqual(before)
  expect(previousCapture(p)?.items).toEqual([a, b])
  expect(previousCapture({ ...p, id: 'elsewhere' })).toBeUndefined()
  expect(previousCapture({ ...p, sessionId: 'new' })).toBeUndefined()
  rememberCapture(p)
  expect(previousCapture(p)).toBeUndefined()
})
it('remembers the last page per PDF and excludes removed, out-of-scope and identically named replacements', () => {
  const p = fixture()
  const draft = restoreCapture(p.papers, [a, b, a])
  expect(draft.items).toEqual([a, b])
  draft.pages.set(a.paperId, 9)
  draft.byPage = true
  const restored = restoreCapture(p.papers, draft.items, draft)
  expect(restored.pages.get('a')).toBe(9)
  expect(restored.pages.get('b')).toBe(8)
  expect(restored.byPage).toBe(true)
  p.comparisonIds = ['b']
  expect(restoreCapture(comparisonPapers(p).papers, draft.items, draft).items).toEqual([b])
  p.comparisonIds = []
  p.papers[1].screening = { status: 'excluded', reason: '不符' }
  expect(restoreCapture(p.papers, draft.items, draft).items).toEqual([a])
  p.papers[0] = createPaper('different', '同名.pdf', 50)
  const stale = restoreCapture(comparisonPapers(p).papers, draft.items, draft)
  expect(stale.items).toEqual([])
  expect(stale.pages.size).toBe(0)
})
it('reopens only the sent snapshots, including a single surviving non-contiguous E label, never the partial answer', () => {
  const m = failed()
  expect(messageEvidence(m)).toEqual([a, b])
  expect(suggestions(m)).toEqual({ rows: [], skipped: 0 })
  expect(messageEvidence({ ...failed([b]), materialLabels: [m.materialLabels![1]] })).toEqual([b])
  expect(messageEvidence({ ...failed([a]), error: '任务已停止' })).toEqual([a])
  expect(messageEvidence({ ...m, error: undefined })).toEqual([a, b])
})
it('keeps unread retry selections separate from evidence and validates the original labels', () => {
  const message = { ...failed(), materialSources: undefined, matrixRetry: [a, b] }
  expect(messageEvidence(message)).toEqual([a, b])
  expect(messageEvidence({ ...message, error: undefined })).toBeUndefined()
  expect(messageEvidence({ ...message, source: a })).toBeUndefined()
  expect(messageEvidence({ ...message, matrixRetry: [b, a] })).toBeUndefined()
  expect(messageEvidence({ ...message, matrixRetry: [a, a] })).toBeUndefined()
})
it('refuses plain Q&A, staged, unfinished, forged, duplicate and mixed references', () => {
  const m = failed()
  for (const fields of [
    { matrix: false },
    { busy: true },
    { unsent: true },
    { source: a },
    { question: m.question + '改变范围' },
    { materialLabels: ['项目记忆'] },
    { materialLabels: ['E1 · 文献 1 · 第 7 页', 'E2 · 文献 1 · 第 8 页'] },
    { materialLabels: ['E1 · 文献 1 · 第 8 页', 'E2 · 文献 2 · 第 8 页'] },
  ]) {
    expect(messageEvidence({ ...m, ...fields })).toBeUndefined()
  }
  expect(messageEvidence(failed([a, a]))).toBeUndefined()
  expect(messageEvidence(failed([{ ...a, quote: '' }]))).toBeUndefined()
  expect(messageEvidence(failed([{ ...a, rect: { x: 0, y: 0, w: 0.5, h: 0.5 } }]))).toBeUndefined()
})
it('honors existing material and character limits without silently clipping the selected source', () => {
  const items = Array.from({ length: 24 }, (_, i) => ({ ...a, page: i + 1 }))
  expect(inBounds(items)).toBe(true)
  expect(inBounds([...items, b])).toBe(false)
  const full = { ...b, quote: '乙'.repeat(52000) }
  expect(inBounds([full])).toBe(true)
  expect(messageEvidence(failed([full, a]))).toBeUndefined()
})
