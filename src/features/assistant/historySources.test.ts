import { afterEach, expect, it, vi } from 'vitest'
import { createProject, newDraft, type Project } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import * as tex from '../writing/texReferences'
import { historySources, staleReads, type HistoryGrant, type HistoryTarget } from './historySources'
import { permittedHistory } from './memories'

afterEach(() => vi.restoreAllMocks())

function fixture() {
  const p = createProject('引用复查')
  p.papers = ['a', 'b'].map((id) => ({
    ...createPaper(id, id + '.pdf', 20),
    doi: '10.1234/' + id,
  }))
  p.drafts = ['主稿', '补充稿'].map((title) => {
    const draft = newDraft(title)
    draft.blocks[0].text = '实验方法\\cite{alpha}'
    draft.texProject = {
      main: 'main.tex',
      files: [
        { name: 'extra.tex', text: '结果\\cite{beta}' },
        { name: 'refs.bib', text: '@book{alpha,doi={10.1234/a}}\n@book{beta,doi={10.1234/b}}' },
      ],
    }
    return draft
  })
  const [first, second] = p.drafts
  p.draftId = first.id
  const all = { kind: 'citationUses', id: 'a' } as const
  const alpha = { ...all, draftId: first.id }
  const beta = { ...alpha, id: 'b' }
  const bibliography = { kind: 'bibliography', id: first.id } as const
  return { p, first, second, all, alpha, beta, bibliography }
}

function grant(p: Project, ...targets: HistoryTarget[]): HistoryGrant {
  const history = historySources()
  history.capture(p, null, undefined, targets)
  return { scope: 'project', records: history.records() }
}

it('一次核验中不同论文和书目共用索引，只解析授权的文稿，下次核验重新读取', () => {
  const { p, first, all, alpha, beta, bibliography } = fixture()
  const library = vi.spyOn(tex, 'texPaperIndex')
  const indexes = vi.spyOn(tex, 'referenceIndexForTex')
  expect(staleReads(p, new Map()).size).toBe(0)
  expect(library).not.toHaveBeenCalled()
  const selected = grant(p, alpha, beta, bibliography)
  expect(library).toHaveBeenCalledTimes(1)
  expect(indexes.mock.calls.map(([, d]) => d.id)).toEqual([first.id])
  const queries = new Map([
    ['章节', selected],
    ['文献', grant(p, all)],
    ['其他引用', grant(p, { kind: 'citationUses', id: 'b' })],
  ])
  vi.clearAllMocks()
  expect(staleReads(p, queries).size).toBe(0)
  expect(library).toHaveBeenCalledTimes(1)
  expect(indexes.mock.calls.map(([, d]) => d.id)).toEqual(p.drafts.map((d) => d.id))
  first.texProject!.files[0].text = '验证\\cite{beta}'
  expect([...staleReads(p, queries)]).toEqual(['章节', '其他引用'])
  expect(library).toHaveBeenCalledTimes(2)
  expect(indexes).toHaveBeenCalledTimes(4)
})

it('切换文稿只改变查看位置，改名、移除、恢复和新增引用按反查范围分别失效', () => {
  const { p, first, second, all, alpha } = fixture()
  const queries = new Map([
    ['所有文稿', grant(p, all)],
    ['指定主稿', grant(p, alpha)],
    ['指定补充稿', grant(p, { ...all, draftId: second.id })],
  ])
  p.draftId = second.id
  first.cursor = { blockId: first.blocks[0].id, offset: 1 }
  expect(staleReads(p, queries).size).toBe(0)
  second.title = '修订稿'
  expect([...staleReads(p, queries)]).toEqual(['所有文稿', '指定补充稿'])
  p.drafts.pop()
  expect([...staleReads(p, queries)]).toEqual(['所有文稿', '指定补充稿'])
  second.title = '补充稿'
  p.drafts.push(second)
  expect(staleReads(p, queries).size).toBe(0)
  p.drafts.push({ ...structuredClone(second), id: 'third' })
  expect([...staleReads(p, queries)]).toEqual(['所有文稿'])
})

it('同 DOI 冲突、论文删除和恢复均重新核对原件，未受影响的引用仍有效', () => {
  const { p, alpha, beta, bibliography } = fixture()
  const queries = new Map([
    ['甲', grant(p, alpha)],
    ['乙', grant(p, beta)],
    ['书目', grant(p, bibliography)],
  ])
  p.papers.push({ ...p.papers[0], id: 'conflict' })
  expect([...staleReads(p, queries)]).toEqual(['甲', '书目'])
  const ambiguous = new Map([['未匹配', grant(p, alpha)]])
  p.papers.pop()
  expect(staleReads(p, queries).size).toBe(0)
  expect([...staleReads(p, ambiguous)]).toEqual(['未匹配'])
  const removed = p.papers.shift()!
  expect([...staleReads(p, queries)]).toEqual(['甲', '书目'])
  p.papers.push(removed)
  expect(staleReads(p, queries).size).toBe(0)
})

it('同编号的读取快照和实时稿件独立核对，拒绝变动的整页且不记录其余引用', () => {
  const { p, alpha, beta } = fixture()
  const live = structuredClone(p)
  const history = historySources(() => live)
  live.drafts[0].blocks[0].text = '修订方法\\cite{alpha}'
  expect(() => history.capture(p, null, undefined, [beta, alpha])).toThrow('资料已变化')
  expect(history.records()).toEqual([])
  history.capture(p, null, undefined, [beta])
  expect(history.records()).toHaveLength(1)
  expect(JSON.stringify(history.records())).not.toContain('结果')
})

it('过期的写作引用不影响其他模块的授权，切回写作后继续阻止旧值', () => {
  const { p, alpha, beta } = fixture()
  const queries = new Map<string, HistoryGrant>([
    ['写作', { ...grant(p, alpha), scope: 'write' }],
    ['笔记', { ...grant(p, beta), scope: 'notes' }],
  ])
  const scopes = new Map([...queries].map(([turn, g]) => [turn, g.scope]))
  p.messages = [...scopes.keys()].map((id) => ({
    id, question: id, answer: id, sessionId: p.sessionId, excludeFromHistory: true,
  }))
  const allowed = () => [...permittedHistory(p, scopes, staleReads(p, queries)).history]
  p.view = 'write'
  expect(allowed()).toEqual(['写作'])
  p.view = 'notes'
  p.drafts[0].blocks[0].text = '修订方法\\cite{alpha}'
  expect(allowed()).toEqual(['笔记'])
  p.view = 'write'
  expect(allowed()).toEqual([])
})
