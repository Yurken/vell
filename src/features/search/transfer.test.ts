import { readMaterial } from '../assistant/taskMaterials'
import { describe, expect, it } from 'vitest'
import { createProject, currentDraft, type Run } from '../../shared/model'
import { compose, materialAnchors, materialIssue } from '../assistant/shared'
import { additionalSearchItems } from '../assistant/materialScope'
import { runSelection } from '../assistant/runEvidence'
import { createPaper, find, newNote } from '../workspace/shared'
import { projectPassages, type Passage } from './corpus'
import { lexical } from './ranking'
import { insertItem, literalPassages, materialForQuestion } from './transfer'

function sample() {
  const p = createProject('测试')
  const a = { paperId: 'a', page: 3, quote: '第一处原文' }
  const b = { paperId: 'b', page: 4, quote: '第二处原文' }
  p.papers = [createPaper('a', '甲.pdf', 20), createPaper('b', '乙.pdf', 20)]
  const draft = currentDraft(p)
  draft.blocks = [{ id: 'x', text: '两篇研究的范围不同。', source: a, extraSources: [b] }]
  const run: Run = {
    id: 'run-1',
    name: '首次试验',
    log: '原始日志',
    config: '私有配置',
    created: 1,
    result: '准确率为 81.3%',
  }
  p.runs = [run]
  const literal = (q: string) => literalPassages(p, find(p, q), q).find((row) => row.item)?.item
  const select = (item: Passage) => ({ ...materialForQuestion(p, item), id: 'local' })
  return { p, draft, a, b, run, literal, select }
}

describe('检索资料交接', () => {
  it('独立标题和正文均能检索，入稿和提问仍使用笔记原文', () => {
    const { p, literal, select, a } = sample()
    const note = { ...newNote('研究说明\n\n' + '数据'.repeat(250) + '正文尾段', a), title: 'Ablation 对照' }
    p.notes = [note]
    const row = literal('ablation')!
    expect(row.hit).toMatchObject({ title: note.title, noteId: note.id })
    expect(literal('正文尾段')?.hit.title).toBe(note.title)
    expect(insertItem(row)).toMatchObject({ noteId: note.id, text: note.text, source: a })
    expect(select(row)).toMatchObject({ text: note.text, label: '笔记 · ' + note.title })
    expect(materialIssue(p, [select(row)])).toBeUndefined()
    const items = projectPassages(p, 'notes')
    expect(lexical('ablation', items).map((r) => r.index)).toEqual([0])
    expect(lexical('正文尾段', items)).toHaveLength(1)
    expect(items[0].material.text).toMatch(/^研究说明/)
    note.text = ''
    expect(find(p, 'ablation')).toMatchObject([{ noteId: note.id, title: note.title }])
    expect(literal('ablation')).toBeUndefined()
  })

  it('直接入稿、批量入稿与提问携带同一组锚点，发送只含可见文字', () => {
    const { p, draft, a, b, literal, select } = sample()
    const row = literal('研究的范围')!
    const grant = select(row)
    expect(insertItem(row)).toMatchObject({ source: a, extraSources: [b] })
    expect(materialAnchors(p, [grant])).toEqual([a, b])
    expect(materialIssue(p, [grant])).toBeUndefined()
    const payload = compose('核对', [grant])
    expect(payload).not.toContain('两篇研究的范围不同')
    expect(payload).toContain('read_material')
    expect(
      [grant].map((_, i) => readMaterial([grant], { id: 'M' + (i + 1) }).result.text).join('\n'),
    ).toContain('两篇研究的范围不同')
    expect(payload).not.toMatch(/原文|searchOrigin|paperId|extraSources/)
    draft.blocks[0].extraSources = undefined
    expect(materialIssue(p, [grant])).toContain('已变化')
    draft.blocks[0].extraSources = [b]
    p.papers.pop()
    expect(materialIssue(p, [grant])).toContain('已变化')
  })
  it('检索日志或参数不产生可转交材料，精确结果可回查，改动后拒发', () => {
    const { p, run, literal, select } = sample()
    expect(literal('原始日志')).toBeUndefined()
    expect(literal('私有配置')).toBeUndefined()
    const grant = select(literal('81.3%')!)
    expect(runSelection(p, [grant])?.map((x) => x.id)).toEqual([run.id])
    expect(materialIssue(p, [grant])).toBeUndefined()
    expect(compose('比较', [grant])).not.toMatch(/原始日志|私有配置|run-1/)
    run.result = '准确率为 90%'
    expect(materialIssue(p, [grant])).toBeTruthy()
    expect(runSelection(p, [grant])).toBeUndefined()
  })
  it('混合检索仅使用可见结果片段，不能把仅名称的片段当作观测值', () => {
    const { p, run, select } = sample()
    run.name = '重复'.repeat(250)
    run.result = '指标一=78%\n' + '对照组'.repeat(210) + '\n指标二=90%'
    const [name, first] = projectPassages(p, 'experiments').map(select)
    expect(runSelection(p, [name])).toBeUndefined()
    expect(materialIssue(p, [first])).toBeUndefined()
    expect(runSelection(p, [first])?.map((x) => x.id)).toEqual([run.id])
    const payload = compose('比较', [first])
    expect(payload).not.toContain('指标一=78%')
    expect(payload).toContain('read_material')
    expect(
      [first].map((_, i) => readMaterial([first], { id: 'M' + (i + 1) }).result.text).join('\n'),
    ).toContain('指标一=78%')
    expect(payload).not.toMatch(/指标二|原始日志|私有配置/)
    run.result = run.result.replace('78', '79')
    expect(runSelection(p, [first])).toBeUndefined()
    expect(materialIssue(p, [first])).toBeTruthy()
  })
  it('只更新重新选择的同一条笔记，跳过重复片段，保留原有的其他资料', () => {
    const { p, literal, select } = sample()
    const note = newNote('课堂观察')
    p.notes = [note]
    const old = select(literal('课堂')!)
    const other = { ...select(literal('81.3%')!), id: 'other' }
    const picked = [other, old]
    expect(additionalSearchItems(p.id, picked, [old, old])).toEqual({
      keep: picked,
      incoming: [],
      updated: 0,
    })
    note.text = '课堂观察修订'
    const fresh = select(literal('课堂')!)
    expect(additionalSearchItems(p.id, picked, [fresh, other, fresh])).toEqual({
      keep: [other],
      incoming: [fresh],
      updated: 1,
    })
    expect(old.text).toBe('课堂观察')
  })

  it('明确限定的材料不能追加普通检索结果，项目之间不复用已选片段', () => {
    const { p, literal, select } = sample()
    const grant = select(literal('81.3%')!)
    const foreign = { ...grant, searchOrigin: { ...grant.searchOrigin!, projectId: 'elsewhere' } }
    const item = { id: 'text', label: '原始材料', text: '正文' }
    for (const current of [
      foreign,
      { ...item, matrix: true },
      {
        ...item,
        replyOrigin: { submissionId: 's', draftId: 'draft', round: 1, commentId: 'c', state: 'initial' },
      },
    ])
      expect(additionalSearchItems(p.id, [current], [grant])).toBeUndefined()
    expect(additionalSearchItems(p.id, [], [foreign])).toBeUndefined()
    expect(additionalSearchItems(p.id, [], [grant, item])).toBeUndefined()
  })

  it('临时授权不能用于另一项目，原笔记被覆盖或删除后停止发送', () => {
    const { p, select, literal } = sample()
    const note = newNote('仅在课堂观察时成立。')
    p.notes = [note]
    const grant = select(literal('课堂')!)
    expect(materialIssue(p, [grant])).toBeUndefined()
    expect(materialIssue({ ...p, id: 'other' }, [grant])).toBeTruthy()
    note.text = '已覆盖'
    expect(materialIssue(p, [grant])).toBeTruthy()
    p.notes = []
    expect(materialIssue(p, [grant])).toBeTruthy()
  })
})
