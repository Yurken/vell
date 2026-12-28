import type { Run } from '../../shared/model'
import { hasResult, missingResult } from '../experiments/comparisonData'
import { metricValues } from '../experiments/shared'

const fields = [
  [
    'sampleCount',
    '样本数',
    /样本[数量]|样本大小|受试者人数|样本规模|\bsample (?:size|count)s?\b|\bnumber of (?:samples|participants|subjects)\b/i,
  ],
  ['seed', '随机种子', /随机种子|种子值|\bseeds?\b/i],
  ['group', '分组条件', /分组|组别|组间条件|\b(?:groups?|grouping|group conditions?|study arms?)\b/i],
  ['unit', '单位', /单位|\bunits?\b/i],
  [
    'config',
    '参数',
    /参数|训练设置|实验配置|超参|\b(?:hyperparameters?|parameters?|configuration|training settings?)\b/i,
  ],
  ['dataVersion', '数据版本', /数据(?:集)?版本|版本的数据集|\bdata(?:set)? version\b/i],
  ['revision', '代码版本', /代码版本|提交号|\b(?:commit|code version|revision)\b/i],
  [
    'environment',
    '运行环境',
    /(?:运行|硬件|软件|实验|计算|测试)环境|设备配置|硬件配置|\b(?:hardware|environment|runtime|gpu|cpu)\b/i,
  ],
  ['reported', '论文报告值', /原文报告值|论文报告值|原文数值|\breported (?:results?|values?)\b/i],
] as const

export function requestedFields(text: string) {
  const question = text.normalize('NFKC')
  return fields.filter(([, , pattern]) => pattern.test(question))
}
export function absentFields(fields: ReturnType<typeof requestedFields>, run: Run) {
  return fields.flatMap(([key, label]) => {
    if (key === 'sampleCount')
      return Number.isSafeInteger(run.sampleCount) && run.sampleCount! > 0 ? [] : [label]
    const text = run[key]?.trim() ?? ''
    if (!missingResult(text) && !/^(?:未填写|未提供|待补|待定|unknown|tbd)$/i.test(text)) return []
    if (key === 'unit' && hasResult(run)) {
      const numbers = [...metricValues(run.result).values()]
      if (numbers.length && numbers.every((n) => n.unit)) return []
    }
    return [label]
  })
}
