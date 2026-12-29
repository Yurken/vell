import type { ConditionKey, conditionsFor } from './reviewConditions'
import './conditions.css'

type Props = {
  rows: ReturnType<typeof conditionsFor>
  selected: ConditionKey[]
  change: (keys: ConditionKey[]) => void
}
export function ConditionPicker({ rows, selected, change }: Props) {
  if (!rows.length) return null
  return (
    <div className="sub-conditions" role="group" aria-label="选择实验条件">
      {rows.map(({ key, label, value, requested }) => (
        <label key={key}>
          <input
            type="checkbox"
            aria-label={label}
            checked={selected.includes(key)}
            onChange={(e) =>
              change(e.target.checked ? [...selected, key] : selected.filter((k) => k !== key))
            }
          />
          <span>{label}</span>
          <span className="sub-condition-value">{value}</span>
          {requested && <span className="sub-requested">意见提及</span>}
        </label>
      ))}
    </div>
  )
}
