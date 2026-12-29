import { describe, expect, it } from 'vitest'
import { outcomeLimit, outcomePatch, parseOutcome } from './outcomeTable'
import { metricValues } from './shared'

describe('将结果表的一行填入登记表单', () => {
  it('仅传选中的实测值与条件，配置、预期、论文报告、原日志均不进入交接数据', () => {
    const csv = [
      'name,config,paper_value,score,latency,seed,sample_count,unit,status,log,expected,accuracy_target,备注',
      '"A,1","model=x",91%,0,12.5ms,0,40,%,completed,"private\n日志",95,96,88',
      'B,config,81,7,18ms,9,40,%,planned,secret,99,100,77',
    ].join('\r\n')
    const table = parseOutcome(csv, 'result.CSV')
    expect(table.rows[0].name).toBe('A,1')
    expect(JSON.stringify(table)).not.toMatch(/private|secret|model=x|91%|expected|accuracy_target|备注/)
    const [first, second] = table.rows
    expect(outcomePatch(first, [])).toBeUndefined()
    expect(outcomePatch(first, [5, 6, 7])).toBeUndefined()
    expect(outcomePatch(first, [0, 1, 2, 3, 8, 9, 10, 11, 12])).toEqual({ result: 'score = 0' })
    const patch = outcomePatch(first, [7, 6, 5, 4, 3, 4])!
    expect(patch).toEqual({ result: 'score = 0\nlatency = 12.5ms', seed: '0', sampleCount: 40, unit: '%' })
    expect(metricValues(patch.result!, patch.unit).get('score')).toMatchObject({ value: 0, unit: '%' })
    expect(metricValues(patch.result!, patch.unit).get('latency')).toMatchObject({ value: 12.5, unit: 'ms' })
    expect(outcomePatch(second, [3, 4, 5, 6, 7])).toBeUndefined()
    expect(outcomePatch(undefined, [0])).toBeUndefined()
  })
  it('支持粘贴电子表格和中文列，保留零值、负数、科学计数及未预定义的指标名', () => {
    const rows = parseOutcome(
      '\ufeff名称\t运行状态\t测量值\tBLEU\t随机种子\t样本量\t单位\t论文报告值\n甲\t已记录\t-1.2e-3\t0\t0002\t18\tms\t88',
    ).rows
    expect(outcomePatch(rows[0], [0, 1, 2, 3, 4, 5, 6, 7])).toEqual({
      result: '测量值 = -1.2e-3\nBLEU = 0',
      seed: '0002',
      sampleCount: 18,
      unit: 'ms',
    })
  })
  it('逐条拦截失败、计划、状态异常和缺测，不误用表内残值', () => {
    const sheet = parseOutcome(
      [
        'run,status,failure,score',
        'A,failed,OOM,999',
        'B,planned,,98',
        'C,running,,97',
        'D,completed,aborted,96',
        'E,,,95',
        'F,unknown,,94',
        'G,ok,,NaN',
        'H,ok,,Infinity',
        'I,ok,3',
        'J,completed,,0%',
      ].join('\n'),
    )
    expect(sheet.rows.map((r) => r.issue)).toEqual([
      '运行失败',
      '尚未完成',
      '尚未完成',
      '运行失败',
      '状态不明',
      '状态不明',
      '没有有效实测值',
      '没有有效实测值',
      '列数与表头不一致',
      '',
    ])
    for (const row of sheet.rows.slice(0, -1)) {
      expect(row.fields).toEqual([])
      expect(outcomePatch(row, [3])).toBeUndefined()
    }
    expect(outcomePatch(sheet.rows.at(-1), [3])).toEqual({ result: 'score = 0%' })
    expect(parseOutcome('score,failed\n92,true').rows[0].fields).toEqual([])
    expect(parseOutcome('score,planned\n92,1').rows[0].fields).toEqual([])
  })
  it('拒绝预期和报告值的中英文变体、复合单元格、重复列；无效样本数独立略过', () => {
    const headers = [
      '预期指标',
      '结果预期值',
      '期望准确率',
      '目标得分',
      'F1（论文报告）',
      'accuracyExpected',
      'target-score',
      'acc_plan',
      'score_threshold',
      'paperValue',
      'reported_accuracy',
      '参数',
      'epochs',
      'lr',
    ]
    const values = headers.map(() => 99).join(',')
    const [only] = parseOutcome(headers.join(',') + '\n' + values).rows
    expect(only.issue).toBe('没有有效实测值')
    const [row] = parseOutcome('score,acc,countdown,samples,seed\n"70; foo=900","93\n12",5,-1,0').rows
    expect(row.notice).toContain('样本数无效')
    expect(outcomePatch(row, [0, 1, 2, 3, 4])).toEqual({ result: 'countdown = 5', seed: '0' })
    expect(() => parseOutcome('status,状态,score\nok,失败,99')).toThrow('实验状态')
    expect(() => parseOutcome('seed,random_seed,score\n0,1,99')).toThrow('随机种子')
  })
  it('实测值和预期值分行存放时，按数值类型排除预期和论文报告', () => {
    const { rows } = parseOutcome('数值类型,accuracy\n预期,99\n论文报告,98\n实测,80')
    expect(rows.slice(0, 2).every((row) => row.fields.length === 0)).toBe(true)
    expect(outcomePatch(rows[2], [1])).toEqual({ result: 'accuracy = 80' })
  })
  it('保留原 CSV/TSV 准入限制，拒绝超量、无效字符和其他文件', () => {
    expect(() => parseOutcome('score\n1', 'task.log')).toThrow('CSV 或 TSV')
    expect(() => parseOutcome('score\n1\u0000')).toThrow('UTF-8')
    expect(() => parseOutcome('score\n"1')).toThrow('引号未闭合')
    expect(() => parseOutcome('测量值\n' + '测'.repeat(Math.ceil(outcomeLimit / 3)))).toThrow('2 MiB')
    expect(() => parseOutcome('score\n' + '1\n'.repeat(501))).toThrow('500')
    expect(() => parseOutcome('score,score\n1,2')).toThrow('列名')
  })
})
