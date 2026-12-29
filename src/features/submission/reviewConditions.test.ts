import { expect, test } from 'vitest'
import { createProject, type Run, type Submission } from '../../shared/model'
import { absentFields, appendConditions, conditionsFor, requestedFields } from './reviewConditions'
import { recordForRun, recordsFor, matchRecords, reviewMaterials } from './reviewEvidence'

const run: Run = {
  id: 'b',
  name: '对照试验',
  result: '准确率=85%',
  config: 'private-config',
  environment: 'private-host',
  log: 'private-log',
  repository: '/private/repo',
  interpretation: 'private-summary',
  expected: 'private-expectation',
  created: 2,
  sampleCount: 317,
  seed: '0',
  group: '低温组',
  dataVersion: 'dataset-v8',
  revision: 'r15',
  reported: '准确率 72%',
}

test('只列出有实测结果的记录里的公开条件，保留种子零并标明意见提及的字段', () => {
  const question = '请说明样本量、随机种子、单位、参数、GPU 以及 dataset version。'
  const rows = conditionsFor(run, question)
  expect(rows.map(({ label, value, requested }) => [label, value, requested])).toEqual([
    ['样本数', '317', true],
    ['随机种子', '0', true],
    ['分组条件', '低温组', false],
    ['单位', '%', true],
    ['数据版本', 'dataset-v8', true],
    ['代码版本', 'r15', false],
    ['论文报告值', '准确率 72%', false],
  ])
  expect(JSON.stringify(rows)).not.toContain('private')
  for (const status of ['失败', '计划中'] as const)
    expect(conditionsFor({ ...run, status }, question)).toEqual([])
  for (const result of ['', '准确率=不知道', '预期准确率 77%', 'unknown', 'accuracy=N/A'])
    expect(conditionsFor({ ...run, result }, question)).toEqual([])
})

test('占位值、猜测、路径和多行值不能作为条件补入，缺失提示与可选项一致', () => {
  const withheld: Run = {
    ...run,
    sampleCount: 0,
    seed: 'unknown',
    group: '不清楚',
    result: '85',
    unit: '待确认',
    revision: '/private/repo',
    dataVersion: 'C:\\private\\files',
    reported: '估计为 87%',
  }
  expect(conditionsFor(withheld, '')).toEqual([])
  expect(
    absentFields(requestedFields('样本量、种子、组别、单位、代码版本、数据版本和论文报告值'), withheld),
  ).toEqual(['样本数', '随机种子', '分组条件', '单位', '数据版本', '代码版本', '论文报告值'])
  for (const seed of [
    '未记录',
    '未提供',
    '不知道',
    'TBD',
    'n.a.',
    '0\n参数',
    'token=123',
    'https://example.test/seed',
    'logs/seed.txt',
  ]) {
    expect(
      conditionsFor({ ...run, seed }, '').some((row) => row.key === 'seed'),
      seed,
    ).toBe(false)
  }
})

test('没有独立单位时，只有所有实测值明确使用同一单位才可补入', () => {
  const unitOf = (result: string, unit?: string) =>
    conditionsFor({ ...run, result, unit }, '单位').find((c) => c.key === 'unit')?.value
  expect(unitOf('p=81%; r=73％')).toBe('%')
  expect(unitOf('81', 'mg/kg')).toBe('mg/kg')
  for (const value of ['p=81%; r=4ms', 'p=81%; r=73', 'p=81%; r=未知', 'p=81%; p=73%', '0.5'])
    expect(unitOf(value), value).toBeUndefined()
})

test('按实验分组只补选中且未引用的字段，保留手写内容、已写实测值和换行风格', () => {
  const original = '　感谢审稿人。\r\n  '
  const [count, seed] = conditionsFor(run, '样本数')
  const first = appendConditions(original, run.name, [count])
  expect(first).toBe(original + '\r\n\r\n「对照试验」\r\n样本数 317')
  const next = appendConditions(first, run.name, [count, seed, seed])
  expect(next).toBe(first + '\r\n随机种子 0')
  const manual = next + '\r\n\r\n补充核查记录。'
  expect(appendConditions(manual, run.name, [seed, count])).toBe(manual)
  expect(appendConditions(manual, '重复试验', [seed])).toBe(manual + '\r\n\r\n「重复试验」\r\n随机种子 0')
  const result = '「对照试验」\n准确率=85%'
  expect(appendConditions(result, run.name, [seed])).toBe(result + '\n\n「对照试验」\n随机种子 0')
  expect(appendConditions(original, run.name, [])).toBe(original)
  expect(appendConditions(original, run.name, [{ ...seed, value: '/private/file' }])).toBe(original)
  expect(appendConditions(original, '/private/run', [seed])).toBe(original)
  expect(appendConditions(original, run.name, [{ ...count, label: 'private-config' }])).toBe(first)
})

test('同名记录可按次序、条件、数值和标签筛选；发给助手的材料不含局部标识和条件', () => {
  const project = createProject('审稿')
  const first = { ...run, id: 'a', created: 1, sampleCount: 109, seed: '911', dataVersion: 'dataset-v1' }
  project.runs = [run, first]
  const c = { id: 'c', text: '请说明样本量', reply: '', resolved: false }
  const s: Submission = {
    id: 's',
    draftId: project.draftId,
    status: '返修',
    venue: '会议',
    deadline: '',
    comments: [c],
  }
  const { runs } = recordsFor(project, s, c)
  expect(runs[0]).toEqual(recordForRun(project, run, c))
  expect(runs[0].title).toBe(run.name)
  expect(runs[0].displayTitle).toContain('第 2 次')
  const search = (query: string) => matchRecords(runs, query, false).map((x) => x.row.id)
  for (const q of ['第2次', '317', 'dataset-v8', '样本数 317']) expect(search(q), q).toEqual(['b'])
  expect(search('数据版本')).toEqual(['b', 'a'])
  expect(search('private')).toEqual([])
  expect(reviewMaterials(c, [runs[0]])).toEqual([
    { label: '审稿意见', text: c.text },
    { label: '实验结果 · 对照试验', text: run.result, runId: 'b' },
  ])
  const failed: Run = { ...run, status: '失败', group: '/private/group' }
  project.runs = [failed, first]
  expect(recordForRun(project, failed, c).displayTitle).toBe('对照试验 · 第 2 次')
})
