import { describe, expect, it } from 'vitest'
import { createProject, type Run } from '../../shared/model'
import { defaultSheetColumns, linkedRun, parseRunSheet, runInputs, sharedMetrics } from './shared'

const run = (result: string): Run => ({ id: 'r', name: 'r', config: '', log: '', created: 1, result })

describe('实验记录导入', () => {
  it('保留原始行和 UTF-8 数据，解析换行、逗号、引号和空值', () => {
    const raw =
      '\uFEFFname,config,acc,耗时,seed\r\n"对照, 1","x=""1""\nnext",0,125ms,7\r\n,small,,120ms,4\r\n'
    const sheet = parseRunSheet('对照表.csv', raw)
    const { nameIndex, resultIndices } = defaultSheetColumns(sheet.headers)
    const rows = runInputs(sheet, nameIndex, resultIndices)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      name: '对照, 1',
      config: 'config = x="1"\nnext\nseed = 7',
      result: 'acc = 0\n耗时 = 125ms',
    })
    expect(rows[0].log).toContain('"对照, 1","x=""1""\nnext",0,125ms,7')
    expect(rows[1]).toMatchObject({ name: '对照表 #2', result: '耗时 = 120ms' })
  })
  it('允许用户调整 TSV 中哪些字段是结果，不把公式当代码执行', () => {
    const sheet = parseRunSheet('实验.tsv', '名称\t字段1\t字段2\na\t=1+2\t0.02')
    expect(runInputs(sheet, 0, [2])[0]).toMatchObject({
      name: 'a',
      config: '字段1 = =1+2',
      result: '字段2 = 0.02',
    })
  })
  it.each(['a,b\na,"bad', 'a,b\n1,2,3', 'x,x\n1,2', 'x,\na,b', 'heading\n', 'a,b\n"x"y,z'])(
    '拒绝损坏的日志 %s',
    (data) => expect(() => parseRunSheet('x.csv', data)).toThrow(),
  )
  it('避免一次提交过多记录', () => {
    expect(() => parseRunSheet('x.csv', 'id\n' + 'a\n'.repeat(501))).toThrow(/500/)
  })
})
describe('实验比对与引用', () => {
  it('只比较显式给出、口径一致的指标', () => {
    const metrics = sharedMetrics([run('acc=75.3%; F1:0.5; 时间:1s'), run('acc=79.2％\n时间:800ms')])
    expect(metrics).toEqual([
      {
        name: 'acc',
        entries: [
          { value: 75.3, label: '75.3%', unit: '%' },
          { value: 79.2, label: '79.2%', unit: '%' },
        ],
      },
    ])
    expect(sharedMetrics([run('精度=1\n精度=2'), run('精度=3')])).toEqual([])
    expect(sharedMetrics([run('0'), run('0.5')])).toEqual([])
    expect(sharedMetrics([run('速度=1,200'), run('速度=1,250')])).toEqual([])
    expect(sharedMetrics([run('acc=75%, F1=0.3'), run('acc=80%, F1=0.4')])).toHaveLength(2)
  })
  it('历史文稿引用仍可阻止改写实验', () => {
    const project = createProject('p')
    expect(linkedRun(project, 'r')).toBe(false)
    project.drafts[0].versions.push({
      id: 'v',
      created: 1,
      title: 'v',
      blocks: [{ id: 'b', text: '', runId: 'r' }],
    })
    expect(linkedRun(project, 'r')).toBe(true)
  })
})
