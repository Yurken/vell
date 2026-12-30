import { readMaterial } from '../assistant/taskMaterials'
import { afterEach, expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import { createPaper, find } from '../workspace/shared'
import { forgetSearch, resumeSearch, saveSearch } from '../search/continuation'
import { literalPassages, materialForQuestion } from '../search/transfer'
import { vectorCorpus, type Passage } from '../search/corpus'
import { additionalSearchItems } from './materialScope'
import { compose, materialIssues } from './shared'

afterEach(() => forgetSearch())

function data() {
  const p = createProject('扫描对照')
  const paper = createPaper('original', '两组实验.pdf', 21)
  const marks = [0.1, 0.6].map((x, i) => ({
    id: 'mark-' + i,
    note: '手校 85%',
    source: { paperId: paper.id, page: 5, quote: '未勾选的题注', rect: { x, y: 0.2, w: 0.25, h: 0.1 } },
  }))
  paper.annotations = marks
  p.papers.push(paper)
  const literal = () => literalPassages(p, find(p, '手校'), '手校').map((x) => x.item!)
  const sorted = () => vectorCorpus(p, 'papers', [], paper.id).filter((x) => x.hit.annotationField === 'note')
  const grant = (item: Passage, i = 0) => ({ ...materialForQuestion(p, item), id: 'picked-' + i })
  return { p, marks, literal, sorted, grant }
}

it('原图位置留在本机，同页相同校正文字按框区分，重新排序不重复添加', () => {
  const { p, literal, sorted, grant } = data()
  const selected = literal().map(grant)
  const ranked = sorted().map(grant)
  expect(selected).toHaveLength(2)
  expect(selected[0].label).not.toEqual(selected[1].label)
  expect(materialIssues(p, selected).size).toBe(0)
  const next = additionalSearchItems(p.id, selected.slice(0, 1), ranked)!
  expect(next.incoming).toEqual([ranked[1]])
  expect(next.updated).toBe(0)
  const outgoing = compose('请核对', next.keep)
  expect(outgoing).not.toContain('手校 85%')
  expect(outgoing).toContain('read_material')
  expect(
    next.keep.map((_, i) => readMaterial(next.keep, { id: 'M' + (i + 1) }).result.text).join('\n'),
  ).toContain('手校 85%')
  expect(outgoing).not.toMatch(/未勾选的题注|rect|original|mark-|#2/)
})

for (const mode of ['literal', 'sorted'] as const) {
  it(mode + ' 编辑后标记待发项，返回检索时仅保留未改的框，不把旧选中项顺延到下一条', () => {
    const context = data()
    const { p, marks, grant } = context
    const picked = context[mode]()
    const chosen = picked.map(grant)
    saveSearch(p.id, {
      scope: 'papers',
      q: '手校',
      advanced: mode === 'sorted',
      include: true,
      selected: 'original',
      picked,
      top: 100,
      paused: false,
      current: picked[0].id,
      expanded: picked[0],
      visited: picked[0],
    })
    marks[0].note = '手校 83%'
    expect([...materialIssues(p, chosen).keys()]).toEqual(['picked-0'])
    expect(resumeSearch(p)).toMatchObject({
      staleCurrent: true,
      lost: 1,
      expanded: undefined,
      picked: [picked[1]],
    })
    const update = additionalSearchItems(p.id, chosen, context[mode]().map(grant))!
    expect(update.updated).toBe(1)
    expect(update.incoming[0].text).toBe('手校 83%')
    marks[1].source.rect.x = 0.7
    expect(materialIssues(p, chosen).size).toBe(2)
    marks.splice(0, 2)
    expect(resumeSearch(p)?.picked).toEqual([])
    expect(materialIssues(p, chosen).size).toBe(2)
  })
}

it('同名同编号文献不能跨项目复用授权', () => {
  const context = data()
  const { p } = data()
  const selected = context.sorted().map(context.grant)
  expect(materialIssues(p, selected).size).toBe(2)
  expect(additionalSearchItems(p.id, [], selected)).toBeUndefined()
})
