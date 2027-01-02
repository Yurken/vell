import { useState } from 'react'
import { premiseText } from '../notes/premises'
import type { Source } from '../../shared/model'
import { rangeLabel, taskLabel } from '../reader/studyRecords'
import { styleOf, labels } from '../reader/markup'
import type { ReadingItem } from './readingTransfer'

const groups = { annotations: '标注', studies: '研读记录', notes: '摘录笔记' } as const

export function describe(item: ReadingItem) {
  const page = '第 ' + item.source.page + ' 页'
  switch (item.kind) {
    case 'progress':
      return {
        label: '阅读进度',
        text: page + ' · ' + item.value.zoom + '%' + (item.value.spread ? ' · 双页' : ''),
        quote: '',
      }
    case 'annotations':
      return {
        label: page + ' · ' + labels[styleOf({ id: item.key, ...item.value })],
        text: item.value.note || item.source.quote || '框选',
        quote: item.value.note ? item.source.quote : '',
      }
    case 'studies':
      return {
        label: rangeLabel(item.value) + ' · ' + taskLabel(item.value),
        text: item.value.text,
        quote: '',
      }
    case 'notes':
      return {
        label: page,
        text: [item.value.title?.trim(), item.value.text, premiseText(item.value.premises)].filter(Boolean).join('\n'),
        quote: item.value.title?.trim() && item.value.text === item.source.quote ? '' : item.source.quote,
      }
  }
}

type Props = {
  items: ReadingItem[]
  selected: Set<string>
  change: (next: Set<string>) => void
  open?: (s: Source) => void
}
function Toggle({
  label,
  items,
  selected,
  change,
}: Pick<Props, 'items' | 'selected' | 'change'> & { label: string }) {
  const count = items.filter((i) => selected.has(i.key)).length
  const checked = count > 0 && count === items.length
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={!items.length}
      ref={(e) => {
        if (e) e.indeterminate = count > 0 && !checked
      }}
      onChange={() => {
        const next = new Set(selected)
        for (const i of items) {
          if (checked) next.delete(i.key)
          else next.add(i.key)
        }
        change(next)
      }}
    />
  )
}

function Choice({ item, selected, change, open }: { item: ReadingItem } & Omit<Props, 'items'>) {
  const { label, text, quote } = describe(item)
  const [more, set] = useState(false)
  const progress = item.kind === 'progress'
  const toggle = !progress && (!!quote || text.length > 24 || text.includes('\n'))
  return (
    <div className="gl-choice">
      <div className="row">
        <label className="row fill">
          <Toggle
            label={label + ' · ' + text.slice(0, 60)}
            items={item.skip ? [] : [item]}
            selected={selected}
            change={change}
          />
          <span className="muted">{label}</span>
          <span className="cut fill">{text}</span>
        </label>
        {item.skip && <span className="muted">{item.skip}</span>}
        {item.skip && progress && open && (
          <button className="link" onClick={() => open(item.source)}>
            查看第 {item.source.page} 页
          </button>
        )}
        {toggle && (
          <button className="link" aria-expanded={more} onClick={() => set(!more)}>
            {more ? '收起' : '展开'}
          </button>
        )}
      </div>
      {more && (
        <div className="gl-preview">
          {text}
          {quote && quote !== text && <blockquote className="quote">{quote}</blockquote>}
        </div>
      )}
    </div>
  )
}
export function ReadingChoices(props: Props) {
  const { items, selected, change } = props
  const available = items.filter((i) => !i.skip)
  const progress = items.find((i) => i.kind === 'progress')
  return (
    <>
      <div className="row">
        <label className="row">
          <Toggle label="全选可带入记录" items={available} selected={selected} change={change} />
          全选
        </label>
        <span className="muted">
          已选 {selected.size} / {available.length}
        </span>
      </div>
      <div className="scroller gl-checks">
        {progress && <Choice item={progress} {...props} />}
        {Object.entries(groups).map(([kind, title]) => {
          const group = items.filter((i) => i.kind === kind)
          if (!group.length) return null
          const enabled = group.filter((i) => !i.skip)
          return (
            <section key={kind} aria-label={title}>
              <label className="row gl-section">
                <Toggle label={'全选' + title} items={enabled} selected={selected} change={change} />
                {title} · {group.length}
              </label>
              {group.map((item) => (
                <Choice key={item.key} item={item} {...props} />
              ))}
            </section>
          )
        })}
      </div>
      {!available.length && (
        <span role="status" className="muted">
          没有可新增的记录
        </span>
      )}
    </>
  )
}
