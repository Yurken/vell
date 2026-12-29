import type { Run } from '../../shared/model'
import { hasResult, missingResult } from '../experiments/comparisonData'
import { metricValues } from '../experiments/shared'

const fields = [
  [
    'sampleCount',
    '样本数',
    /样本[数量]|样本大小|受试者人数|样本规模|\bsample (?:size|count)s?\b|\bnumber of (?:samples|participants|subjects)\b/i,
  ],
  ['seed', '随机种子', /种子|\bseeds?\b/i],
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

export type ConditionKey = 'sampleCount' | 'seed' | 'group' | 'unit' | 'dataVersion' | 'revision' | 'reported'
type Condition = { key: ConditionKey; label: string; value: string; requested: boolean }

// The checklist also understands private fields such as runtime and
// parameters. Only these seven columns can become selectable facts.
const allowed = new Map<ConditionKey, string>()
for (const [key, label] of fields) {
  if (key !== 'config' && key !== 'environment') allowed.set(key, label)
}

function known(value: string) {
  const text = value.normalize('NFKC').trim()
  return (
    !missingResult(text) &&
    !/^(?:[?]+|(?:暂?无|没有)(?:数据|记录)?|未知|不详|不知道|不清楚|不确定|不适用|暂?未(?:记录|填写|提供|设置|测量|测定|核实)|待补(?:充)?|待定|待测|unknown|unspecified|not (?:known|recorded|available|specified|applicable|measured|provided)|n\.a\.?|tbd|tba)$/i.test(
      text,
    ) &&
    !/^(?:可能|推测|估计|预计|预期|猜测|猜想|假设|计划|待核对|待确认|\b(?:expected|estimated|predicted|hypothetical)\b)/i.test(
      text,
    )
  )
}

function containsPrivateText(value: string) {
  return /[\p{Cc}\u2028\u2029]|(?:^|[\s=:：'"(])(?:[a-z]:[\\/]|[~/\\]|\.{1,2}[\\/])|\/[^\s/]+\.[a-z]{2,}\b|:\/\/|\\|\b(?:api[_-]?key|password|token)\s*[:=]/iu.test(
    value.normalize('NFKC'),
  )
}

function safeValue(key: ConditionKey, value: string) {
  if (!known(value) || containsPrivateText(value)) return false
  if (key === 'reported' && !/\p{N}/u.test(value)) return false
  if (
    key === 'sampleCount' &&
    (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1)
  )
    return false
  return true
}

function observed(run: Run) {
  return (
    hasResult(run) &&
    run.result.split(/[\n;；]/).some((line) => known(line.replace(/^[^:：=]+[:：=]/, '')) && known(line))
  )
}

function measuredUnit(run: Run) {
  if (!observed(run)) return
  const values = metricValues(run.result)
  const parts = run.result.split(/[\n;；]+|[，,](?=\s*[^，,\n;；:=：]+[:=：])/).filter((s) => s.trim())
  if (!values.size || values.size !== parts.length || !parts.every(known)) return
  const units = new Set([...values.values()].map((n) => n.unit))
  if (units.size === 1) return [...units][0]
}

function conditionValue(run: Run, key: ConditionKey) {
  let value = String(run[key] ?? '').trim()
  if (key === 'unit' && !known(value)) value = measuredUnit(run) ?? ''
  return safeValue(key, value) ? value : undefined
}

export function conditionsFor(run: Run, question: string): Condition[] {
  if (!observed(run)) return []
  const requested = new Set(requestedFields(question).map(([key]) => key))
  const rows: Condition[] = []
  for (const [key, label] of allowed) {
    const value = conditionValue(run, key)
    if (value) rows.push({ key, label, value, requested: requested.has(key) })
  }
  return rows
}

export function absentFields(fields: ReturnType<typeof requestedFields>, run: Run) {
  return fields.flatMap(([key, label]) => {
    const present =
      key === 'config' || key === 'environment' ? known(run[key]?.trim() ?? '') : conditionValue(run, key)
    return present ? [] : [label]
  })
}

export function appendConditions(
  reply: string,
  name: string,
  rows: ReturnType<typeof conditionsFor>,
  separate = false,
): string {
  const title = name.trim()
  if (!title || containsPrivateText(title)) return reply
  const header = '「' + title + '」'
  const existing = new Set<string>()
  let tail: string[] = []
  for (const block of reply.split(/\r?\n[ \t]*\r?\n+/)) {
    const [heading, ...lines] = block.trim().split(/\r?\n/)
    tail = heading === header ? lines : []
    for (const line of tail) existing.add(line.trim())
  }
  const lines: string[] = []
  const labels = new Set<string>()
  for (const { key, value } of rows) {
    const label = allowed.get(key)
    if (!label || !safeValue(key, value) || labels.has(label)) continue
    labels.add(label)
    const line = label + ' ' + value.trim()
    if (!existing.has(line)) lines.push(line)
  }
  if (!lines.length) return reply
  const newline = reply.includes('\r\n') ? '\r\n' : '\n'
  const sameGroup =
    !separate &&
    tail.length > 0 &&
    tail.every((line) =>
      [...allowed.values()].some(
        (label) => line.startsWith(label + ' ') && !lines.some((next) => next.startsWith(label + ' ')),
      ),
    )
  const gap =
    !reply || reply.endsWith(newline + newline) ? '' : reply.endsWith(newline) ? newline : newline + newline
  return (
    reply +
    (sameGroup ? (reply.endsWith(newline) ? '' : newline) : gap + header + newline) +
    lines.join(newline)
  )
}
