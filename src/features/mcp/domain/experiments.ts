import { outcomeDraft, outcomeIssue, saveOutcome } from '../../experiments/outcome'
import { saveRecords } from '../../experiments/recordChanges'
import type { RunInput } from '../../experiments/shared'
import { check, find, id, integer, option, optionalText, source, text, tool, verifySource } from './fields'

const observations = {
  config: optionalText,
  result: optionalText,
  failure: text(10000),
  log: text(150000, true),
  group: text(250, true),
  seed: text(120, true),
  sampleCount: integer(1, Number.MAX_SAFE_INTEGER),
  unit: text(120, true),
  reported: optionalText,
  interpretation: optionalText,
  revision: text(512, true),
  environment: optionalText,
  dataVersion: text(512, true),
}

function validate(draft: RunInput) {
  check(draft.status === '失败' || !draft.failure, '请仅在失败时填写原因')
  if (draft.status !== '计划中') {
    const issue = outcomeIssue(draft)
    check(!issue, issue)
  }
}

export const experimentTools = [
  tool(
    'save_run',
    '登记实验，缺省为计划中。传 runId 可修订未被引用的实验。实测需 result，失败需 failure。不会执行代码。',
    {
      runId: id,
      name: text(512),
      status: option('计划中', '已记录', '失败'),
      source,
      planId: id,
      codeSnapshotId: id,
      ...observations,
    },
    [],
    (p, { runId, ...a }) => {
      const old = runId ? find(p.runs, runId, '实验') : undefined
      if (a.planId) find(p.plans, a.planId, '研究计划')
      if (a.source) verifySource(p, a.source)
      check(
        !old?.outcome || (!a.source && !a.planId && a.status !== '计划中'),
        '实测记录须保留原实验计划和出处',
      )
      const row: RunInput = {
        name: '',
        config: '',
        result: '',
        log: '',
        ...old,
        ...a,
        status: a.status ?? (old ? (old.status ?? '已记录') : '计划中'),
      }
      row.name = row.name.trim()
      if (old && row.status !== (old.status ?? '已记录')) {
        check(old.status !== '计划中', '请使用 vell_record_outcome 另存实验计划的实测或失败结果')
        row.result = a.result ?? ''
        row.failure = a.failure
      }
      validate(row)
      const error = saveRecords(p, [row], old)
      check(!error, error)
      return { runId: runId ?? p.runs[0].id, status: row.status }
    },
  ),
  tool(
    'record_outcome',
    '为计划中的实验追加实测或失败记录，保留原计划及预期值。runId 为实验计划标识。',
    {
      runId: id,
      name: text(512),
      status: option('已记录', '失败'),
      ...observations,
    },
    ['runId'],
    (p, { runId, ...fields }) => {
      const run = find(p.runs, runId, '实验计划')
      const draft = outcomeDraft(p, run)
      check(draft, '只能为计划中的实验追加结果')
      const row = { ...draft, ...fields }
      validate(row)
      const saved = saveOutcome(p, run, row)
      check(saved.id, saved.error || '无法记录实验结果')
      return { runId: saved.id, previousId: run.id }
    },
  ),
]
