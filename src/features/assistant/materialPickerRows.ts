import type { Run } from '../../shared/model'
import { duplicateRunNames } from '../experiments/runNames'
import type { Material } from './materialScope'

export type PickerOption = { item: Material; label: string }
export type PickerRow = PickerOption & {
  checked: boolean
  stale: boolean
  disabled: boolean
  toggle: Material
}

export function pickerOptions(items: Material[], runs: Run[]): PickerOption[] {
  const names = duplicateRunNames(runs)
  return items.map((item) => {
    const name = item.originRunId && names.get(item.originRunId)
    return { item, label: name ? '实验 · ' + name : item.label }
  })
}

const compact = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·]+/g, '')
export function filterPicker(rows: PickerOption[], query: string) {
  const needle = query.trim().toLowerCase()
  if (!needle) return rows
  const short = compact(needle)
  return rows.filter(
    ({ item, label }) =>
      label.toLowerCase().includes(needle) ||
      (!!short && compact(label).includes(short)) ||
      item.text.toLowerCase().includes(needle),
  )
}

export function pickerRows(
  rows: PickerOption[],
  selected: Material[],
  issues: Map<string, string>,
): PickerRow[] {
  const ids = new Map(selected.map((item) => [item.id, item]))
  // The experiment detail page supplies a temporary ID for an analysis.
  // A result-only grant (runId without originRunId) is never interchangeable.
  const analyses = new Map<string, Material>()
  for (const s of selected) if (s.originRunId && !s.recordProjectId) analyses.set(s.originRunId, s)
  return rows.map((row) => {
    const { item } = row
    const previous = ids.get(item.id) ?? (item.originRunId ? analyses.get(item.originRunId) : undefined)
    const stale = !!previous && issues.has(previous.id)
    // Pre-filled analysis must be removed in the preview before re-selection.
    const disabled = stale && previous?.id !== item.id
    return {
      ...row,
      checked: !!previous && !stale,
      stale,
      disabled,
      toggle: previous && !stale ? previous : item,
    }
  })
}
