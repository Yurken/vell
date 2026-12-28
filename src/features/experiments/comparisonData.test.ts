import { describe, expect, it } from 'vitest'
import { createProject, type Run } from '../../shared/model'
import { undo } from '../writing/shared'
import { analysisRequest, comparisonCSV, insertRuns, runParagraph } from './comparisonData'
import { linkedRun, sharedMetrics } from './shared'

function run(id: string): Run {
  return {
    id,
    name: id,
    created: 1,
    config: 'seed=2',
    result: 'acc=85%',
    log: 'private-log',
    repository: 'private-repository',
    environment: 'CPU',
    source: { paperId: 'p', quote: 'private-text', page: 2 },
  }
}

describe('实验对比', () => {
  it('保留特殊字符并转义表格公式，只导出明确列入对比的字段', () => {
    const runs = [run('=HYPERLINK("bad")'), run('数据,2')]
    const csv = comparisonCSV(runs)
    expect(csv).toContain('"\'=HYPERLINK(""bad"")"')
    expect(csv).toContain('"数据,2"')
    expect(csv).not.toMatch(/private/)
    expect(JSON.stringify(analysisRequest(runs))).not.toMatch(/private/)
  })
  it('计划值和失败值不能当成实验结果', () => {
    for (const status of ['计划中', '失败'] as const) {
      const runs = [run('a'), { ...run('b'), result: 'acc=101%', status, previousId: 'a' }]
      const project = createProject('project')
      project.runs = runs
      expect(linkedRun(project, 'a')).toBe(true)
      expect(sharedMetrics(runs)).toEqual([])
      expect(comparisonCSV(runs)).not.toContain('101%')
      expect(JSON.stringify(analysisRequest(runs))).not.toContain('101%')
    }
  })
  it('写入验证整组记录，撤销时保留人工改动', () => {
    const p = createProject('project')
    p.runs = [run('a'), run('b')]
    const draft = p.drafts[0]
    const insert = p.runs.map((r) => ({ id: r.id, original: runParagraph(r), text: r.name }))
    const apply = () => insertRuns(p, draft.id, draft.blocks[0].id, '', insert)
    p.runs[1].status = '失败'
    expect(apply()).toBe(false)
    expect(draft.blocks).toHaveLength(1)
    p.runs[1].status = '已记录'
    expect(apply()).toBe(true)
    expect(draft.blocks.map((b) => b.runId)).toEqual(['a', 'b'])
    draft.blocks[1].text = '人工改动'
    undo(draft)
    expect(draft.blocks).toHaveLength(2)
  })
})

it('写稿只替换未使用的空占位，撤销后恢复原有定位和其他段落', () => {
  const p = createProject('工作区')
  p.runs = [run('a'), run('b')]
  const d = p.drafts[0]
  const before = structuredClone(d.blocks)
  const entries = p.runs.map((r) => ({ id: r.id, text: r.name, original: runParagraph(r) }))
  expect(insertRuns(p, d.id, before[0].id, '', entries)).toBe(true)
  expect(d.blocks.map((b) => b.runId)).toEqual(['a', 'b'])
  undo(d)
  expect(d.blocks).toEqual(before)
  expect(d.cursor?.blockId).toBe(before[0].id)
  d.blocks[0].text = '引言'
  expect(insertRuns(p, d.id, before[0].id, '引言', entries)).toBe(true)
  expect(d.blocks.map((b) => b.text)).toEqual(['引言', 'a', 'b'])
  undo(d)
  expect(d.blocks.map((b) => b.text)).toEqual(['引言'])
})
