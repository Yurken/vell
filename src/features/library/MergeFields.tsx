import { useState } from 'react'
import { accessLabel, hasPdf, statusLabels, statusOf, type Entry } from './records'
import { fields, mergeBlocker, mergeEntries, mergeFields, mergePlan } from './merge'
import { tagsOf, type LibraryProps } from './shared'
import { sameBib } from './bibMetadata'

export function Decisions({
  a,
  b,
  edit,
  close,
  notify,
  incoming,
}: Pick<LibraryProps, 'edit' | 'notify'> & { close: () => void; a: Entry; b: Entry; incoming?: boolean }) {
  const [plan, setPlan] = useState(() => mergePlan(a, b))
  const [error, setError] = useState('')
  const pair = [a, b]
  const blocked = mergeBlocker(a, b)
  const decision = (entry: Entry) =>
    [statusLabels[statusOf(entry)], entry.screening?.reason].filter(Boolean).join(' · ')
  const combined = tagsOf([a.tags, b.tags].join(',')).join('，')
  function save() {
    let issue = ''
    edit((p) => {
      issue = mergeEntries(p, a.id, incoming && !hasPdf(b) ? b : b.id, plan)
    })
    if (issue) return setError(issue)
    notify('已合并书目')
    close()
  }
  return (
    <>
      <div className="lib-merge">
        <div className="lib-merge-row">
          <span>优先保留</span>
          {pair.map((item, i) => (
            <label key={item.id}>
              <input
                type="radio"
                name="preferred"
                checked={plan.preferred === item.id}
                aria-label={'优先保留第 ' + (i + 1) + ' 条'}
                onChange={() => setPlan(mergePlan(item, pair[1 - i]))}
              />
              {incoming ? (i ? '待导入' : '项目内') : accessLabel(item)}
            </label>
          ))}
        </div>
        {fields
          .filter((key) => a[key] || b[key])
          .map((key) => (
            <div className="lib-merge-row" key={key}>
              <span>{mergeFields[key]}</span>
              {pair.map((entry, i) => (
                <label key={entry.id}>
                  {a[key] !== b[key] && (
                    <input
                      type="radio"
                      name={key}
                      checked={plan.fields[key] === entry.id}
                      aria-label={mergeFields[key] + ' · 第 ' + (i + 1) + ' 条'}
                      disabled={!entry[key]}
                      onChange={() => setPlan({ ...plan, fields: { ...plan.fields, [key]: entry.id } })}
                    />
                  )}
                  <span>{entry[key] || '—'}</span>
                </label>
              ))}
            </div>
          ))}
        {!sameBib(a.bib, b.bib) && (
          <div className="lib-merge-row">
            <span>出版信息</span>
            {pair.map((entry, i) => (
              <label key={entry.id}>
                <input
                  type="radio"
                  name="bib"
                  checked={plan.bib === entry.id}
                  aria-label={'出版信息 · 第 ' + (i + 1) + ' 条'}
                  disabled={!entry.bib}
                  onChange={() => setPlan({ ...plan, bib: entry.id })}
                />
                <span>
                  {entry.bib
                    ? [
                        '@' + entry.bib.type,
                        ...Object.entries(entry.bib.fields).map(([k, v]) => k + ' ' + v),
                      ].join(' · ')
                    : '—'}
                </span>
              </label>
            ))}
          </div>
        )}
        {!incoming && (a.screening || b.screening) && (
          <div className="lib-merge-row">
            <span>筛选</span>
            {pair.map((entry, i) => (
              <label key={entry.id}>
                <input
                  type="radio"
                  name="screening"
                  checked={plan.decision === entry.id}
                  aria-label={'筛选 · 第 ' + (i + 1) + ' 条'}
                  onChange={() => setPlan({ ...plan, decision: entry.id })}
                />
                <span>{decision(entry)}</span>
              </label>
            ))}
          </div>
        )}
        {combined && <div className="lib-meta">合并标签 · {combined}</div>}
      </div>
      {blocked || error ? (
        <div className="red" role="alert">
          {blocked || error}
        </div>
      ) : (
        <p className="lib-meta">
          {incoming
            ? '更新项目内的书目，保留原有筛选记录和主题。'
            : (hasPdf(a) || hasPdf(b) ? '保留 PDF、标注和摘录。' : '') + '合并主题和筛选记录，移除多余书目。'}
        </p>
      )}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={!!blocked || !plan.decision} onClick={save}>
          确认合并
        </button>
      </div>
    </>
  )
}
