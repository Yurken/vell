import { describe, it, expect } from 'vitest'
import { emptyWorkspace, currentProject, type Run } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { pendingChecks } from '../workspace/recentWork'
import { decodeManifest, manifest } from '../backup/shared'
import { linkedRun } from './shared'
import { retryPlan, saveRecords } from './recordChanges'
import { analysisRequest, hasResult } from './comparisonData'
import { outcomeDraft, saveOutcome, mergeReadings } from './outcome'

function setup() {
  const workspace = emptyWorkspace()
  const project = currentProject(workspace)
  const paper = createPaper('a'.repeat(64), '论文.pdf', 80)
  project.papers = [paper]
  const plan: Run = {
    id: 'trial',
    name: '对照组',
    status: '计划中',
    config: 'fold=5',
    seed: '13',
    sampleCount: 36,
    unit: '%',
    dataVersion: 'D2',
    group: '对照',
    environment: 'A',
    reported: '准确率 78%',
    interpretation: '待验证的假设',
    result: '准确率=90%',
    log: '内部明细',
    source: { paperId: paper.id, page: 7, quote: '原句' },
    created: 5,
  }
  project.runs = [plan]
  return { workspace, project, plan, draft: outcomeDraft(project, plan)! }
}
describe('按实验计划登记结果', () => {
  it('沿用计划与原句，不把预期、计划样本、日志或假设作为观测', () => {
    const { workspace, project, plan, draft } = setup()
    expect(pendingChecks(project)).toContainEqual(
      expect.objectContaining({ runId: plan.id, category: '实验待登记' }),
    )
    expect(draft).toMatchObject({
      previousId: plan.id,
      seed: '13',
      unit: '%',
      config: 'fold=5',
      reported: plan.reported,
      expected: plan.result,
      source: plan.source,
      result: '',
      log: '',
    })
    expect(draft.interpretation).toBeUndefined()
    expect(draft.sampleCount).toBeUndefined()
    const saved = saveOutcome(project, plan, { ...draft, result: '准确率=0%', sampleCount: 24 })
    expect(saved.id).toBe(project.runs[0].id)
    expect(plan.status).toBe('计划中')
    expect(hasResult(plan)).toBe(false)
    expect(hasResult(project.runs[0])).toBe(true)
    expect(linkedRun(project, plan.id)).toBe(true)
    expect(pendingChecks(project)).toEqual([])
    const text = analysisRequest([project.runs[0]]).materials[0].text
    expect(text).toContain('准确率=0%')
    expect(text).not.toMatch(/90%|36|内部明细|待验证的假设/)
    const restored = decodeManifest(manifest(workspace)).projects[0]
    expect(restored.runs[0]).toEqual(project.runs[0])
    expect(restored.runs[1]).toEqual(plan)
    expect(outcomeDraft(project, plan)?.name).toBe('对照组 · 第 2 次')
    expect(outcomeDraft(project, project.runs[0])).toBeUndefined()
  })
  it('失败要写原因，只出现一个待核对失败项，复跑前不消费未执行的计划', () => {
    const { project, plan, draft } = setup()
    for (const result of ['', 'score=N/A', ' -- '])
      expect(saveOutcome(project, plan, { ...draft, result }).error).toContain('实测')
    expect(saveOutcome(project, plan, { ...draft, status: '失败', failure: '  ' }).error).toContain(
      '失败原因',
    )
    saveOutcome(project, plan, { ...draft, status: '失败', failure: '显存不足', result: '准确率=70%' })
    const failed = project.runs[0]
    expect(project.runs).toHaveLength(2)
    expect(hasResult(failed)).toBe(false)
    expect(pendingChecks(project).map((h) => h.category)).toEqual(['实验失败'])
    expect(saveRecords(project, [retryPlan(failed)])).toBe('')
    expect(pendingChecks(project).map((h) => h.category)).toEqual(['实验待登记'])
  })
  it('关联计划、快照和输入发生变化时不产生半条记录', () => {
    const { project, plan, draft } = setup()
    draft.result = 'ok'
    expect(saveOutcome(project, plan, { ...draft, codeSnapshotId: 'gone' }).error).toContain('快照')
    expect(saveOutcome(project, { ...plan, config: 'fold=8' }, draft).error).toContain('变化')
    plan.planId = 'gone'
    expect(saveOutcome(project, plan, draft).error).toContain('研究计划')
    expect(project.runs).toHaveLength(1)
  })
  it('只接受选定的测量字段，列明覆盖、丢弃未选择的数据', () => {
    const { draft } = setup()
    const merged = mergeReadings(
      { ...draft, result: '旧值' },
      {
        name: '错名',
        log: '明细',
        status: '失败',
        reported: '猜想',
        result: '新值',
        unit: '%',
        seed: '98',
        sampleCount: 28,
      },
    )
    expect(merged.replaced).toEqual(['结果', '随机种子'])
    expect(merged.changes).toEqual([
      { label: '结果', before: '旧值', after: '新值' },
      { label: '随机种子', before: '13', after: '98' },
      { label: '样本数', before: '', after: '28' },
    ])
    expect(merged.next).toEqual({ ...draft, result: '新值', seed: '98', sampleCount: 28 })
  })
})
