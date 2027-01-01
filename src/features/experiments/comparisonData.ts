import { takePlaceholder } from '../writing/shared'
import { newBlock, type Project, type Run, type Block, type Draft } from '../../shared/model'

export function missingResult(value: string) {
  return /^(?:|[-—–]+|n\/?a|nan|none|null|[+-]?(?:inf(?:inity)?|∞)|未记录|未测|缺失)$/i.test(value.trim())
}

export function hasResult(run: Pick<Run, 'status' | 'result'>) {
  if ((run.status ?? '已记录') !== '已记录') return false
  return run.result.split(/[\n;；]/).some((text) => !missingResult(text.replace(/^[^:：=]+[:：=]/, '')))
}

const fields = [
  ['status', '状态'],
  ['group', '分组条件'],
  ['seed', '随机种子'],
  ['sampleCount', '样本数'],
  ['unit', '默认单位'],
  ['config', '参数'],
  ['reported', '论文报告值'],
  ['result', '观测结果'],
  ['interpretation', '研究者解释'],
  ['revision', '代码版本'],
  ['dataVersion', '数据版本'],
  ['environment', '运行环境'],
  ['failure', '失败原因'],
] as const
type Field = (typeof fields)[number][0]

// Keep cache invalidation in sync with the fields used to build analysisRequest.
export function comparisonInputs(run: Run) {
  return fields.map(([field]) => run[field])
}

function value(run: Run, field: Field) {
  if (field === 'status') return run.status ?? '已记录'
  if (field === 'result' && !hasResult(run)) return ''
  if (field === 'failure' && run.status !== '失败') return ''
  return run[field]?.toString().trim() ?? ''
}

export function comparisonRows(runs: Run[]) {
  return fields
    .map(([field, label]) => {
      const cells = runs.map((run) => value(run, field))
      return { label, cells, changed: new Set(cells).size > 1 }
    })
    .filter((row) => row.cells.some(Boolean))
}

export function analysisRequest(runs: Run[]) {
  return {
    prompt:
      runs.length > 1
        ? '比较所选实验的设置、版本和指标。先判断数据与单位是否可比，再列差异和待核对条件。区分论文报告与实际观测，排除失败和未运行的记录。'
        : '梳理这次实验的条件与可复现性。区分论文报告和实际观测，说明未核实的假设。如有失败，分析可能原因与最小验证步骤。',
    materials: runs.map((run) => ({
      label: '实验 · ' + run.name,
      originRunId: run.id,
      runId: hasResult(run) ? run.id : undefined,
      text: comparisonRows([run])
        .map((row) => row.label + '\n' + row.cells[0])
        .join('\n'),
    })),
  }
}

// Keep local paths, logs, linked PDFs and private workspace identifiers out of exported tables.
export function comparisonCSV(runs: Run[]) {
  const rows = comparisonRows(runs)
  const table = [
    ['实验名称', ...rows.map((row) => row.label)],
    ...runs.map((run, i) => [run.name, ...rows.map((row) => row.cells[i])]),
  ]
  return csvTable(table)
}

export function csvTable(table: string[][]) {
  function cell(text: string) {
    const safe = /^\s*[=+\-@＝＋－＠]/.test(text) ? "'" + text : text
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + table.map((row) => row.map(cell).join(',')).join('\r\n')
}

export function runParagraph(run: Run) {
  const conditions = [
    run.config,
    run.dataVersion && '数据版本 ' + run.dataVersion,
    run.revision && '代码版本 ' + run.revision,
  ]
    .filter(Boolean)
    .join('，')
  return run.name + (conditions ? '（' + conditions + '）' : '') + '\n' + run.result.trim()
}

export function insertRuns(
  project: Project,
  draftId: string,
  after: string,
  baseline: string,
  entries: { id: string; text: string; original: string }[],
) {
  const draft = project.drafts.find((d) => d.id === draftId)
  const index = draft?.blocks.findIndex((b) => b.id === after && b.text === baseline) ?? -1
  if (!draft || index < 0 || entries.length < 2 || new Set(entries.map((e) => e.id)).size !== entries.length)
    return false
  for (const item of entries) {
    const run = project.runs.find((r) => r.id === item.id)
    if (!item.text.trim() || !run || !hasResult(run) || runParagraph(run) !== item.original) return false
  }
  const blocks = entries.map((item) => ({ ...newBlock(item.text.trim()), runId: item.id }))
  insertBatch(project, draft, after, index, blocks)
  return true
}

export function insertBatch(project: Project, draft: Draft, after: string, index: number, blocks: Block[]) {
  const batch = blocks.map(({ id, text }) => ({ id, text }))
  const last = batch[batch.length - 1]
  project.draftId = draft.id
  const replaced = takePlaceholder(draft)
  draft.blocks.splice(replaced ? 0 : index + 1, 0, ...blocks)
  draft.lastInsert = { ...last, after, batch, replaced }
  draft.cursor = { blockId: last.id, offset: last.text.length }
}
