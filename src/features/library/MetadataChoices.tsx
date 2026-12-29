import { useState } from 'react'
import { fieldNames, type Recognized } from './recognition'
type Field = Recognized | 'bibKey'
export type Choices = Partial<Record<Field, string>>
type Props = {
  fileName?: string
  form: Choices
  apply: (changes: Choices) => void
  close: () => void
  items: { key: Field; value: string; from: string }[]
}
const names = { ...fieldNames, bibKey: '引用键' }
export function MetadataChoices({ fileName, form, apply, close, items }: Props) {
  const [checked, setChecked] = useState<Choices>(() => {
    const next: Choices = {}
    const multiple = items.filter((t) => t.key === 'doi').length > 1
    for (const { key, value } of items) {
      if (key === 'doi' && multiple) continue
      if (!form[key] || (key === 'title' && form.title === fileName?.replace(/\.pdf$/i, '')))
        next[key] = value
    }
    return next
  })
  const changes = items.filter((item) => item.value !== form[item.key])
  return (
    <>
      <div className="lib-duplicates">
        {!changes.length && (
          <p className="muted">{items.length ? '书目信息已一致。' : '未识别到可用的书目信息。'}</p>
        )}
        {changes.map(({ key, value, from }) => (
          <label className="list-row lib-recognition" key={key + value}>
            <input
              type="checkbox"
              aria-label={names[key] + ' · ' + value}
              checked={checked[key] === value}
              onChange={(e) => {
                const next = { ...checked }
                if (e.target.checked) next[key] = value
                else delete next[key]
                setChecked(next)
              }}
            />
            <span className="fill">
              <span className="lib-meta">
                {names[key]} · {from}
              </span>
              <span>{value}</span>
              {form[key] && <span className="lib-meta">原值 · {form[key]}</span>}
            </span>
          </label>
        ))}
      </div>
      <div className="actions">
        <button className="btn" onClick={close}>
          返回
        </button>
        <button
          className="btn primary"
          disabled={!changes.some((t) => checked[t.key] === t.value)}
          onClick={() => apply(checked)}
        >
          填入选中字段
        </button>
      </div>
    </>
  )
}
