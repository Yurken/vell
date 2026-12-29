import { expect, it } from 'vitest'
import { createProject, type Source } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { analysisRequest } from '../experiments/comparisonData'
import { runSelection } from './runEvidence'
import {
  compose,
  materialAnchors,
  materialIssue,
  materialIssues,
  projectMaterials,
  sourceScope,
  toggleMaterial,
  type Material,
} from './shared'

it('分析预填的计划、失败和空结果仍核对记录，始终不能作为实测依据', () => {
  for (const status of ['计划中', '失败', '已记录'] as const) {
    const p = createProject('比较')
    const run = {
      id: 'private-run',
      status,
      name: '实验',
      config: '条件',
      result: '',
      log: '日志',
      created: 1,
    }
    p.runs.push(run)
    const items = analysisRequest([run]).materials.map((m) => ({ ...m, id: '临时资料' }))
    expect(runSelection(p, items)).toEqual([])
    expect(materialIssue(p, items)).toBeUndefined()
    expect(compose('分析', items)).not.toMatch(/private-run|日志|originRunId/)
    run.config = '新条件'
    expect(runSelection(p, items)).toBeUndefined()
    expect(materialIssue(p, items)).toContain('实验记录已变化')
    p.runs = []
    expect(materialIssue(p, items)).toContain('移除')
  }
})

it('预审和审稿只核对授权结果，不能用同名实验代替；移除失效项保留有效项', () => {
  const p = createProject('审稿')
  const run = { id: 'a', name: '实验', config: '配置', result: '90%', log: '', created: 1 }
  p.runs = [run, { ...run, id: 'b' }]
  const selected = p.runs.map((r) => ({
    id: 'item-' + r.id,
    label: '实验结果 · ' + r.name,
    runId: r.id,
    text: r.result,
  }))
  expect(materialIssue(p, selected)).toBeUndefined()
  expect(materialIssue(p, [{ ...selected[0], label: '实验结果 · 初版 · 实验' }])).toContain('已变化')
  expect(compose('核对', selected)).not.toContain('配置')
  run.result = '80%'
  expect([...materialIssues(p, selected).keys()]).toEqual(['item-a'])
  expect(runSelection(p, selected)).toBeUndefined()
  const retained = toggleMaterial(selected, selected[0])
  expect(materialIssue(p, retained)).toBeUndefined()
  expect(runSelection(p, retained)?.map((r) => r.id)).toEqual(['b'])
})

it('改动不替换已选快照，显式勾选同一条笔记才更新，删除后须移除', () => {
  const project = createProject('原稿')
  project.question = '如何比较'
  project.notes.push({ id: 'n', text: '初稿', modified: 1 })
  const selected = projectMaterials(project)
  expect(materialIssue(project, selected)).toBeUndefined()
  project.notes[0].text = '修订稿'
  expect(materialIssue(project, selected)).toContain('已变更')
  const current = projectMaterials(project)[1]
  const renewed = toggleMaterial(selected, current)
  expect(selected.map((m) => m.text)).toEqual(['如何比较', '初稿'])
  expect(renewed.map((m) => m.text)).toEqual(['如何比较', '修订稿'])
  expect(materialIssue(project, renewed)).toBeUndefined()
  expect(materialIssue({ ...project, id: '其他项目' }, renewed)).toContain('移除')
  project.notes = []
  expect(materialIssue(project, renewed)).toContain('移除')
  expect(materialIssue(project, toggleMaterial(renewed, current))).toBeUndefined()
})

it('手动选择的实验、文稿、审稿意见、摘要和对比记录分别按当前内容复核', () => {
  const project = createProject('研究')
  const paper = createPaper('private-paper', '论文.pdf', 1)
  project.papers.push({ ...paper, abstract: '摘要', method: '统计方法' })
  project.drafts[0].blocks[0].text = '正文'
  project.runs.push({ id: 'private-run', name: '实验一', result: '75%', config: 'x=1', log: '', created: 1 })
  project.submissions.push({
    id: 'submission',
    draftId: project.drafts[0].id,
    venue: '会议',
    deadline: '',
    status: '准备中',
    comments: [{ id: 'r1', text: '核对数据', reply: '', resolved: false }],
  })
  const selected = projectMaterials(project)
  expect(selected).toHaveLength(5)
  expect(selected[0].runId).toBe('private-run')
  project.runs[0].log = 'private-log'
  project.submissions[0].comments[0].reply = 'private-reply'
  expect(materialIssue(project, selected)).toBeUndefined()
  expect(compose('检查', selected)).not.toContain('private')
  project.runs[0].result = '80%'
  project.drafts[0].blocks[0].text = ''
  project.submissions[0].comments[0].text = '补充说明'
  project.papers = []
  expect(materialIssues(project, selected).size).toBe(5)
})

it('项目内 PDF 移除后原页不可用，本机临时文件与无关联快照不受影响', () => {
  const project = createProject('研究')
  const paper = createPaper('p', '原文.pdf', 99)
  project.papers.push(paper)
  const local = { id: 'a', label: '外部文件', text: '临时内容', external: true }
  const page = { ...local, id: 'p-4', source: { paperId: paper.id, page: 4, quote: '' } }
  const prepared = { id: 'note-n', label: '跨模块材料', text: '仅本次' }
  expect(materialIssue(project, [local, page, prepared])).toBeUndefined()
  project.papers = []
  expect([...materialIssues(project, [local, page, prepared]).keys()]).toEqual([page.id])
})

it('一段正文的主引文和补充引文都保留为本机候选，丢失一项也不自动指定其余来源', () => {
  const project = createProject('引用')
  project.papers.push(createPaper('private-a', '甲.pdf', 1), createPaper('private-b', '乙.pdf', 1))
  const source: Source = { paperId: 'private-a', page: 3, quote: 'private-甲' }
  const other: Source = { paperId: 'private-b', page: 4, quote: 'private-乙' }
  const block = project.drafts[0].blocks[0]
  Object.assign(block, { text: '两项研究', source, extraSources: [other] })
  const selected = toggleMaterial([], projectMaterials(project)[0])
  expect(compose('检查', selected)).not.toContain('private')
  const scope = (items: Material[]) => sourceScope(materialAnchors(project, items))
  expect(scope(selected)).toEqual({ source: undefined, materialSources: [source, other] })
  project.papers.pop()
  expect(scope(selected)).toEqual({ source: undefined, materialSources: [source] })
  block.extraSources = []
  expect(materialIssue(project, selected)).toContain('已变更')
  const [revised] = projectMaterials(project)
  expect(scope([revised]).source).toEqual(source)
  const web = { id: 'w', title: '', authors: '', year: '', doi: '', url: '', accessed: '', quote: '摘录' }
  expect(scope([{ ...revised, web }]).source).toBeUndefined()
  expect(scope([{ id: 'x', label: '其他', text: '无来源' }, revised]).source).toBeUndefined()
})
