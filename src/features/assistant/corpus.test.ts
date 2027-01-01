import { expect, it } from 'vitest'
import { eligibleScope, pageRange, scopedRequest } from './corpus'
import { applyEvent, type Event } from './taskEvents'
import type { Message } from '../../shared/model'
import type { Material } from './materialScope'

const page = (paperId: string, no: number): Material => ({
  external: true,
  id: paperId + '-' + no,
  label: '示例 · 第 ' + no + ' 页',
  source: { page: no, paperId, quote: '' },
  text: '某页文字',
})
const run: Material = {
  id: 'run-private-experiment',
  recordProjectId: 'local-project',
  originRunId: 'private-experiment',
  text: 'N=30',
  label: '结果',
}
it('按需实验与逐条查阅使用同一套凭据过滤，保留无关数值', () => {
  const grant = scopedRequest([{
    ...run,
    label: '实验 · api_key=synthetic-only',
    text: '参数\ntoken=private-test-only\n训练轮次 42\n观察结果\nMRR=0.347',
  }], false)!
  expect(grant.corpus?.runs).toEqual([{
    label: '[已略去疑似凭据]',
    text: '参数\n[已略去疑似凭据]\n训练轮次 42\n观察结果\nMRR=0.347',
  }])
})
it('只授权明确选择的项目页和实验摘要，用本轮编号替代本地 ID', () => {
  const grant = scopedRequest([page('private-a', 2), page('private-b', 5), page('private-a', 9), run], false)!
  expect(grant.corpus!.pages.map((p) => p.paperId)).toEqual(['P1', 'P2', 'P1'])
  expect(JSON.stringify(grant.corpus)).not.toMatch(/private-|local-project/)
  expect(grant.corpus!.runs).toEqual([{ text: 'N=30', label: '结果' }])
  expect(eligibleScope([run], false, true)).toBe(false)
  expect(scopedRequest([run, { id: 'note', label: '笔记', text: '私密' }], false)).toBeUndefined()
  expect(scopedRequest([page('x', 7), page('x', 7)], false)).toBeUndefined()
  expect(
    scopedRequest(
      Array.from({ length: 65 }, (_, i) => page('x', i + 1)),
      false,
    ),
  ).toBeUndefined()
})
it('检索所选页只提供线索，读取单页或批量页才加入可选出处', () => {
  const grant = scopedRequest([page('a', 2), page('b', 5), page('b', 6), page('a', 9)], false)!
  const m: Message = { id: 'm', question: '?', answer: '' }
  const ctx = { draftId: 'd', target: { id: 't', text: '' }, anchors: [], grant }
  const tool = (name: string, pages: number[]) => applyEvent(m, { type: 'tool', name, pages } as Event, ctx)
  tool('search_selected_papers', [0, 1, 2, 3])
  expect(m.tools).toEqual(['检索所选文献'])
  expect(m.coverage).toBeUndefined()
  expect(m.materialSources).toBeUndefined()
  tool('read_selected_page', [0])
  tool('search_selected_papers', [1, 2, 3])
  expect(m.materialSources).toEqual([grant.origins[0]])
  tool('read_selected_pages', [1, 2])
  tool('search_selected_papers', [3])
  expect(m.coverage).toEqual({ total: 4, pages: [0, 1, 2] })
  expect(m.source).toBeUndefined()
  expect(m.materialSources).toEqual(grant.origins.slice(0, 3))
})
it('只提供实际读取的来源供手动确认，不会自动关联未读取页', () => {
  const grant = scopedRequest([page('private-a', 2), page('private-b', 5)], false)!
  const m: Message = { id: 'm', question: '?', answer: '' }
  const ctx = { draftId: 'd', target: { id: 't', text: '' }, anchors: [], grant }
  const read = (pages: number[]) =>
    applyEvent(m, { type: 'tool', name: 'read_selected_page', pages } as Event, ctx)
  read([99])
  expect(m.tools).toBeUndefined()
  read([1])
  read([1])
  expect(m.source).toBeUndefined()
  expect(m.materialSources).toEqual([grant.origins[1]])
  expect(m.tools?.[0]).toContain('第 5 页')
})
it('批量页码去重，拒绝越界、不连续的残缺范围和超量输入', () => {
  expect(pageRange('2-4， 3,7', 7)).toEqual([2, 3, 4, 7])
  for (const v of ['0', '-1', '3-1', '2-', '4,', '1-65', '1-64,65', '200'])
    expect(pageRange(v, 100)).toBeUndefined()
})
