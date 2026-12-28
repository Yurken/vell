import { useMemo, useState } from 'react'
import type { Run } from '../../shared/model'
import { columnIssue, initialRoles, reviewSheet, type ReviewedRow } from './sheetReview'
import type { ColumnRole, RunInput, RunSheet } from './shared'

export type ImportProps = {
  sheet: RunSheet
  runs: Run[]
  onClose: () => void
  onSave: (rows: RunInput[], keepOpen: boolean) => string
}
export const scopes = {
  all: '全部记录',
  errors: '待修正',
  duplicates: '疑似重复',
  incomplete: '未完成',
  selected: '已勾选',
}
type Scope = keyof typeof scopes

export function useSheetReview({ sheet, runs, onSave }: ImportProps) {
  const [roles, setRoles] = useState(() => initialRoles(sheet))
  const [defaults, setDefaults] = useState({ group: '', unit: '' })
  const [fixes, setFixes] = useState(new Map<number, string[]>())
  const [overrides, setOverrides] = useState(new Map<number, boolean>())
  const [done, setDone] = useState(new Set<number>())
  const [scope, setScope] = useState<Scope>('all')
  const [review, setReview] = useState<ReviewedRow>()
  const [error, setError] = useState('')
  const mappingIssue = columnIssue(roles, sheet.headers)
  const rows = useMemo(
    () => reviewSheet(sheet, roles, runs, fixes, defaults).filter((r) => !done.has(r.index)),
    [sheet, roles, runs, fixes, defaults, done],
  )
  const checked = (row: ReviewedRow) =>
    !mappingIssue && !row.error && (overrides.get(row.index) ?? !row.duplicate)
  const chosen = rows.filter(checked)
  const eligible = (row: ReviewedRow) => !row.duplicate && !row.error
  const problems = rows.filter((r) => r.error)
  const sets = {
    all: rows,
    errors: problems,
    duplicates: rows.filter((r) => r.duplicate),
    incomplete: rows.filter(
      (r) => r.input.status === '失败' || r.input.status === '计划中' || !r.input.result,
    ),
    selected: chosen,
  }
  const visible = sets[scope]
  function keepExclusions() {
    setOverrides(new Map([...overrides].filter(([, selected]) => !selected)))
  }
  function assign(index: number, role: ColumnRole) {
    setRoles(roles.map((v, i) => (i === index ? role : v)))
    setError('')
    keepExclusions()
  }
  function correct(row: ReviewedRow, values?: string[]) {
    const next = new Map(fixes)
    if (values) next.set(row.index, values)
    else next.delete(row.index)
    const selected = new Map(overrides)
    if (selected.get(row.index) !== false) selected.delete(row.index)
    setOverrides(selected)
    setFixes(next)
    setReview(undefined)
    setError('')
    if (scope === 'errors' && problems.length === 1) setScope('all')
  }
  function apply() {
    if (!chosen.length || mappingIssue) return
    const pending = !!problems.length
    const failure = onSave(
      chosen.map((r) => r.input),
      pending,
    )
    if (failure) return setError(failure)
    if (pending) {
      setOverrides(new Map(rows.filter((row) => !row.error).map((row) => [row.index, false])))
      setDone(new Set([...done, ...chosen.map((r) => r.index)]))
      setScope('errors')
      setError('')
    }
  }
  return {
    roles,
    assign,
    defaults,
    updateDefaults: (value: typeof defaults) => {
      keepExclusions()
      setDefaults(value)
    },
    chosen,
    checked,
    visible,
    sets,
    scope,
    setScope,
    review,
    setReview,
    correct,
    problem: mappingIssue || error,
    applied: done.size,
    apply,
    toggle: (row: ReviewedRow) => setOverrides(new Map(overrides).set(row.index, !checked(row))),
    clear: () => setOverrides(new Map(rows.map((r) => [r.index, false]))),
    onlyVisible: () => setOverrides(new Map(rows.map((r) => [r.index, visible.includes(r) && eligible(r)]))),
  }
}
