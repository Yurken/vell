import { type Run } from '../../shared/model'
import { hasResult } from './comparisonData'
import { metricValues, type Numeric } from './shared'

import { aggregate, unsuitable, type Exclusion, type Rule } from './metricMath'
export { rules, displayValue, type Rule } from './metricMath'

export type SummaryOptions = {
  metric: string
  unit: string
  rule: Rule
  groupBy: string
  excluded: Set<string>
}
export type Observation = { run: Run; metric?: Numeric; reason: Exclusion; seed: string }
export type Group = {
  name: string
  rows: Observation[]
  included: Observation[]
  failures: number
  excluded: number
  value?: number
}
const fields = new Map([
  ['group', '分组条件'],
  ['dataVersion', '数据版本'],
  ['revision', '代码版本'],
  ['seed', '随机种子'],
  ['none', '不分组'],
])

function parameters(run: Run) {
  const entries = new Map<string, string>()
  for (const line of run.config.split(/[\n;；]+/)) {
    const match = /^([^:=：]+)[:=：](.+)$/.exec(line)
    if (!match) continue
    const key = match[1].trim()
    if (key) entries.set(key, entries.has(key) ? '' : match[2].trim())
  }
  return entries
}

export function groupOptions(runs: Run[]) {
  const options = new Map(fields)
  for (const run of runs) {
    for (const [key, value] of parameters(run)) {
      if (value && !/^(?:seed|random_seed|随机种子)$/i.test(key))
        options.set('config:' + key, '参数 · ' + key)
    }
  }
  return options
}
export function metricOptions(runs: Run[]) {
  const options = new Map<string, Set<string>>()
  for (const run of runs) {
    if (!hasResult(run)) continue
    for (const [name, entry] of metricValues(run.result, run.unit)) {
      if (!options.has(name)) options.set(name, new Set())
      options.get(name)!.add(entry.unit)
    }
  }
  return options
}

function seedOf(run: Run) {
  if (run.seed?.trim()) return run.seed.trim()
  for (const [key, value] of parameters(run)) {
    if (/^(?:seed|random_seed|随机种子)$/i.test(key)) return value
  }
  return ''
}

function condition(run: Run, key: string) {
  if (key === 'none') return '全部运行'
  const name = fields.get(key) ?? key.slice(7)
  const value =
    key === 'group'
      ? run.group
      : key === 'revision'
        ? run.revision
        : key === 'dataVersion'
          ? run.dataVersion
          : key === 'seed'
            ? seedOf(run)
            : parameters(run).get(name)
  return value?.trim() ? name + ' = ' + value.trim() : name + '未设置'
}

function reason(run: Run, metric: Numeric | undefined, options: SummaryOptions): Exclusion {
  if (run.status === '失败') return '失败'
  if (run.status === '计划中') return '未运行'
  return unsuitable(metric, run.sampleCount, options) || (options.excluded.has(run.id) ? '手动排除' : '')
}

export function summarize(runs: Run[], options: SummaryOptions): Group[] {
  const groups = new Map<string, Observation[]>()
  for (const run of runs) {
    const key = condition(run, options.groupBy)
    if (!groups.has(key)) groups.set(key, [])
    const metric = hasResult(run) ? metricValues(run.result, run.unit).get(options.metric) : undefined
    groups.get(key)!.push({ run, metric, reason: reason(run, metric, options), seed: seedOf(run) })
  }
  return Array.from(groups, ([name, rows]) => {
    const included = rows.filter((row) => !row.reason)
    const failures = rows.filter((row) => row.reason === '失败').length
    const excluded = rows.length - included.length - failures
    return {
      name,
      rows,
      included,
      failures,
      excluded,
      value: aggregate(
        included.map((row) => ({ value: row.metric!.value, sampleCount: row.run.sampleCount })),
        options.rule,
      ),
    }
  })
}
