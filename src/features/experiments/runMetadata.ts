import type { Run } from '../../shared/model'

const fields = {
  group: /^(?:group|condition|分组|分组条件|实验组)$/i,
  seed: /^(?:random[ _-]?)?seed$|^随机种子$/i,
  sampleCount: /^(?:samples?|sample[ _-]?count|sample[ _-]?size|样本数|样本量)$/i,
  unit: /^(?:unit|默认单位|单位)$/i,
  reported: /^(?:reported|paper[ _-]?value|论文报告值|报告值)$/i,
  interpretation: /^(?:interpretation|解释|研究者解释|实验解释)$/i,
  status: /^(?:status|状态|实验状态)$/i,
  failure: /^(?:failure|failure[ _-]?reason|失败原因)$/i,
}

// Preserve existing seed = ... text in imported parameters for reproducibility.
export const isMetadata = (header: string) =>
  !fields.seed.test(header) && Object.values(fields).some((pattern) => pattern.test(header))

const statuses: [RegExp, Run['status']][] = [
  [/^(?:已记录|成功|完成|ok|pass|passed|completed?|success|succeeded|recorded)$/i, '已记录'],
  [/^(?:计划中|未运行|planned|pending|queued|running)$/i, '计划中'],
  [/^(?:失败|出错|failed|failure|error|timeout|cancelled|canceled)$/i, '失败'],
]
function statusOf(text: string) {
  return statuses.find(([pattern]) => pattern.test(text))?.[1]
}
export function validStatus(headers: string[], row: string[]) {
  const i = headers.findIndex((key) => fields.status.test(key))
  return i < 0 || !row[i] || !!statusOf(row[i])
}

export function metadata(headers: string[], row: string[]): Partial<Run> {
  const get = (key: keyof typeof fields) => row[headers.findIndex((h) => fields[key].test(h))]
  const result: Partial<Run> = {}
  for (const key of ['group', 'seed', 'unit', 'reported', 'interpretation', 'failure'] as const) {
    const text = get(key)
    if (text) result[key] = text
  }
  const count = get('sampleCount')
  if (/^\d+$/.test(count) && Number.isSafeInteger(+count) && +count > 0) result.sampleCount = +count
  if (get('status')) result.status = statusOf(get('status'))
  else if (result.failure) result.status = '失败'
  return result
}
