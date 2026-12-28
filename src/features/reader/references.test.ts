import { describe, expect, it } from 'vitest'
import { createProject, currentDraft, type Run, type Source } from '../../shared/model'
import { createPaper, newNote } from '../workspace/shared'
import { readerReferences, referencePages } from './references'

function setup() {
  const p = createProject('项目')
  const paper = createPaper('a', '同名.pdf', 1)
  const other = createPaper('b', '同名.pdf', 1)
  p.papers = [paper, other]
  const a = { paperId: 'a', page: 7, quote: '相同摘录' }
  const b = { ...a, paperId: 'b' }
  const earlier = { ...a, page: 4 }
  const run = (id: string, source: Source): Run => ({
    id,
    source,
    name: '实验 ' + id,
    result: '',
    log: '',
    config: '',
    created: 10,
  })
  const draft = currentDraft(p)
  return { p, paper, other, a, b, earlier, run, draft }
}

describe('PDF 引用位置', () => {
  it('仅按 PDF 标识与有出处的有效页定位，不使用文件名、同名原文、对话或已删除笔记', () => {
    const { p, paper, other, a, b, earlier } = setup()
    p.notes = [
      newNote('# 目标笔记', a),
      newNote('其他笔记', b),
      newNote('越界', { ...a, page: 19 }),
      newNote('缺页', { ...a, page: 0 }),
    ]
    p.deletedNotes = [{ note: newNote('已删除', a), deleted: 4, position: 3 }]
    p.messages = [{ id: 'm', source: a, materialSources: [a], question: '模型对话', answer: '答案' }]
    p.plans = [
      {
        id: 'q',
        kind: '假设',
        done: false,
        date: '',
        versions: [
          {
            created: 1,
            text: '新计划',
            sources: [
              { kind: '支持', source: earlier },
              { kind: '反例', source: earlier },
            ],
          },
          { created: 0, text: '旧计划', sources: [{ kind: '支持', source: a }] },
        ],
      },
    ]
    paper.evidence = { method: a, result: b }
    paper.method = '方法一'
    paper.result = '无效关联'
    other.evidence = { dataset: a }
    other.dataset = '越界关联'
    const before = structuredClone(p)
    const rows = readerReferences(p, 'a', 9)
    expect(rows.map((item) => item.hit.title)).toEqual(['假设 · 新计划', '目标笔记', '方法 · 方法一'])
    expect(rows.map((item) => item.hit)).toMatchObject([
      { tab: 'plan', planId: 'q' },
      { tab: 'notes', noteId: p.notes[0].id },
      { tab: 'matrix', matrixCell: { paperId: 'a', field: 'method' }, source: a },
    ])
    expect(referencePages(rows).map(([n, group]) => [n, group.length])).toEqual([
      [4, 1],
      [7, 2],
    ])
    expect(readerReferences(p, 'b', 9).map((row) => row.hit.title)).toEqual(['其他笔记'])
    expect(readerReferences(p, 'missing', 9)).toEqual([])
    expect(p).toEqual(before)
  })
  it('区分独立段落与实验，同页多处证据合并，跨页来源逐页保留', () => {
    const { p, a, b, draft, earlier, run } = setup()
    p.runs = [run('r1', a), run('r2', { ...a, quote: '另一处' }), run('r3', earlier), run('r4', b)]
    const n = newNote('关联笔记', a)
    p.notes = [n]
    draft.blocks = [
      { id: 'one', text: '汇总', source: a, runIds: ['r1', 'r2', 'r3', 'r4'] },
      { id: 'two', text: '汇总', source: a, noteId: n.id },
      { id: 'three', text: '仅关联笔记', noteId: n.id },
      { id: 'four', text: '以原文为准', source: b, noteId: n.id },
    ]
    const rows = readerReferences(p, 'a', 9)
    expect(rows.filter((x) => x.hit.tab === 'write').map((x) => [x.page, x.hit.passage?.blockId])).toEqual([
      [4, 'one'],
      [7, 'one'],
      [7, 'two'],
      [7, 'three'],
    ])
    expect(rows.filter((x) => x.hit.runId).map((x) => x.hit.runId)).toEqual(['r3', 'r1', 'r2'])
    expect(new Set(rows.map((x) => x.key)).size).toBe(rows.length)
  })
  it('兼容多处附加原文，随网页混排或与主出处并列时按文献、页码和段落去重', () => {
    const { p, a, b, draft, earlier } = setup()
    const web = {
      id: 'site',
      url: 'https://example.org/',
      title: '网络参考',
      authors: '',
      year: '',
      doi: '',
      accessed: '',
      quote: '网页内容',
    }
    draft.blocks = [
      { id: 'one', text: '并列出处', source: a, extraSources: [b, { ...a, quote: '同页' }, earlier] },
      { id: 'two', text: '网页与 PDF', web, extraSources: [b, a, { ...a, quote: '同页' }] },
    ]
    p.submissions = [
      {
        id: 's',
        draftId: draft.id,
        venue: '期刊',
        status: '已投稿',
        deadline: '',
        comments: [],
        snapshot: { id: 'v', title: '存档', created: 1, blocks: structuredClone(draft.blocks) },
      },
    ]
    const before = structuredClone(p)
    const locations = (id: string) =>
      readerReferences(p, id, 9).map(({ page, hit }) => [
        page,
        hit.tab,
        hit.submittedBlockId ?? hit.passage?.blockId,
      ])
    expect(locations('a')).toEqual([
      [4, 'write', 'one'],
      [4, 'submission', 'one'],
      [7, 'write', 'one'],
      [7, 'write', 'two'],
      [7, 'submission', 'one'],
      [7, 'submission', 'two'],
    ])
    expect(locations('b')).toEqual([
      [7, 'write', 'one'],
      [7, 'write', 'two'],
      [7, 'submission', 'one'],
      [7, 'submission', 'two'],
    ])
    expect(p).toEqual(before)
  })
  it('冻结送审稿和还原文稿按当时记录取来源，不从当前实验补齐旧稿', () => {
    const { p, a, b, draft, earlier, run } = setup()
    p.runs = [run('r', b), run('other', a)]
    draft.blocks = [{ id: 'block', runId: 'r', text: '当前稿' }]
    draft.frozenRuns = [run('r', earlier)]
    p.submissions = [
      {
        id: 's',
        draftId: draft.id,
        round: 2,
        venue: '学刊',
        status: '已投稿',
        deadline: '',
        comments: [],
        snapshot: {
          id: 'v',
          title: '旧稿',
          created: 1,
          blocks: [
            { id: 'block', text: '送审内容', runId: 'r' },
            { id: 'missing', text: '缺失来源', runId: 'other' },
          ],
          runs: [run('r', a)],
        },
      },
    ]
    const rows = readerReferences(p, 'a', 9)
    expect(rows.map(({ page, hit }) => [page, hit.category])).toEqual([
      [4, '文稿'],
      [7, '送审稿'],
      [7, '实验'],
    ])
    expect(rows[1].hit).toMatchObject({
      submitted: true,
      submittedBlockId: 'block',
      review: { submissionId: 's' },
      title: '学刊 · 第 2 轮 · 第 1 段 · 送审内容',
    })
    expect(readerReferences(p, 'b', 9).map((row) => row.hit.category)).toEqual(['实验'])
  })
})
