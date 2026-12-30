import { readMaterial } from '../assistant/taskMaterials'
import { expect, test } from 'vitest'
import { createProject, type Run } from '../../shared/model'
import { validExtensions } from '../backup/validation'
import { analysisRequest } from '../experiments/comparisonData'
import { runSelection, saveRunChoices, verifyRunChoice } from './runEvidence'
import { compose, projectMaterials } from './shared'

function setup() {
  const p = createProject('课题')
  p.runs = ['A', 'B'].map((id, i) => ({
    id: 'local-id-' + id,
    name: '复测',
    config: '设置 ' + i,
    created: 100 + i,
    repository: '/local/dir',
    log: 'LOCAL LOG',
    result: '误差率 = 0%',
  }))
  return p
}

test('实测保留同名不同记录，按首次选择去重，未发送实验时不推断', async () => {
  const p = setup()
  const [a, b] = projectMaterials(p).filter((m) => m.runId)
  const plain = { label: a.label, text: a.text }
  expect(runSelection(p, [plain])).toEqual([])
  expect(await saveRunChoices([])).toBeUndefined()
  const selection = runSelection(p, [b, plain, a, b])!
  expect(selection.map((c) => c.id)).toEqual([b.runId, a.runId])
  const choices = await saveRunChoices(selection)
  expect(choices).toHaveLength(2)
  const sent = compose('比较', [a, b])
  expect(sent).not.toContain('误差率 = 0%')
  expect(sent).toContain('read_material')
  expect([a, b].map((_, i) => readMaterial([a, b], { id: 'M' + (i + 1) }).result.text).join('\n')).toContain(
    '误差率 = 0%',
  )
  expect(sent).not.toMatch(/LOCAL LOG|local-id-|\/local\/dir|runId|baseline/)
  expect(JSON.stringify(choices)).not.toMatch(/误差率|设置|LOCAL LOG|local\/dir|复测/)
})

test('来自审稿和预审的显式实测与完整实验材料共用当前记录，预填后改名或改值须重新选择', () => {
  const p = setup(),
    r = p.runs[0]
  const materials = [
    { label: '当前实验结果 · ' + r.name, runId: r.id, text: r.result },
    ...analysisRequest([r]).materials,
  ]
  expect(runSelection(p, materials)).toHaveLength(1)
  for (const patch of [
    { name: '新名' },
    { result: '85%' },
    { status: '计划中' },
    { status: '失败' },
    { result: 'N/A' },
    { id: 'other' },
  ] satisfies Partial<Run>[]) {
    const changed = { ...p, runs: [{ ...r, ...patch }] }
    for (const item of materials) expect(runSelection(changed, [item])).toBeUndefined()
  }
})

test('重启后只回查同一次实测，设置、状态和结果参与核对，本地日志和目录不参与', async () => {
  const p = setup(),
    run = p.runs[0]
  const [choice] = (await saveRunChoices(runSelection(p, analysisRequest([run]).materials)!))!
  const saved = JSON.parse(JSON.stringify(choice))
  expect(await verifyRunChoice(saved, { ...run, log: '补录', repository: 'new' })).toMatchObject(choice)
  expect(await verifyRunChoice(saved)).toBeUndefined()
  for (const patch of [
    { created: 999 },
    { config: '另一批' },
    { name: '新名' },
    { status: '失败' },
    { seed: '1234' },
    { result: '11%' },
  ] satisfies Partial<Run>[])
    expect(await verifyRunChoice(saved, { ...run, ...patch })).toBeUndefined()
  expect(await verifyRunChoice(saved, p.runs[1])).toBeUndefined()
})

test('备份保留实验摘要，拒绝无效或重复候选并兼容早期会话', async () => {
  const p = setup()
  const choices = (await saveRunChoices(runSelection(p, analysisRequest(p.runs).materials)!))!
  p.messages = [{ id: 'm', question: '问', answer: '答', runChoices: choices }]
  expect(validExtensions(JSON.parse(JSON.stringify(p)))).toBe(true)
  for (const list of [
    [choices[0], choices[0]],
    [{ ...choices[1], baseline: 'invalid' }],
    [{ ...choices[0], id: '' }],
  ]) {
    p.messages[0].runChoices = list
    expect(validExtensions(p)).toBe(false)
  }
  delete p.messages[0].runChoices
  expect(validExtensions(p)).toBe(true)
})
