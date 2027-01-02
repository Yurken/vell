import { useState } from 'react'
import type { Source } from '../../shared/model'
import { Dialog, TaskPanel } from '../../shared/ui'
import { excerptKey, excerptText, type Excerpt } from './excerpts'

type Props = {
  destination: string
  items: Excerpt[]
  selected: Set<Excerpt>
  set: (items: Set<Excerpt>) => void
  blocked: boolean
  back: () => void
  locate: (s: Source) => void
  retain: (items: Excerpt[]) => void
}
export function ExcerptReview({ destination, items, back, locate, retain, selected, set, blocked }: Props) {
  const [confirm, ask] = useState(false)
  const checked = items.filter((e) => selected.has(e))
  const missed = items.length - checked.length
  const save = () => {
    if (!blocked && destination) retain(checked)
  }
  return (
    <TaskPanel title="临时摘录" onClose={back}>
      <div className="row">
        <label className="row">
          <input
            type="checkbox"
            aria-label="全选摘录"
            checked={missed === 0}
            ref={(el) => {
              if (el) el.indeterminate = !!checked.length && !!missed
            }}
            onChange={() => set(new Set(missed ? items : []))}
          />
          全选
        </label>
        <span className="muted">
          已选 {checked.length} / {items.length}
        </span>
        <span className="fill" />
        <span className="cut" title={destination}>
          {destination ? '保留到 ' + destination : '请先填写项目名称'}
        </span>
      </div>
      <div className="scroller results">
        {items.map((item, index) => (
          <div className="temp-entry" key={excerptKey(item)}>
            <div className="row">
              <label className="row fill">
                <input
                  type="checkbox"
                  aria-label={'选择第 ' + (index + 1) + ' 条摘录'}
                  checked={selected.has(item)}
                  onChange={() => {
                    const next = new Set(selected)
                    if (next.has(item)) next.delete(item)
                    else next.add(item)
                    set(next)
                  }}
                />
                {item.ocr !== undefined
                  ? '识别文字'
                  : item.translation
                    ? item.translation.language + '译文'
                    : '原文'}
              </label>
              <button className="link" onClick={() => locate(item.source)}>
                第 {item.source.page} 页
              </button>
            </div>
            <div className="temp-readable">{excerptText(item)}</div>
            {item.translation && (
              <details>
                <summary>原句</summary>
                <div className="quote temp-readable">{item.source.quote}</div>
              </details>
            )}
          </div>
        ))}
      </div>
      <div className="actions">
        <button className="btn" onClick={back}>
          返回阅读
        </button>
        <button
          className="btn primary"
          disabled={!destination || blocked}
          onClick={() => (missed ? ask(true) : save())}
        >
          {checked.length ? '保留 PDF 和所选摘录' : '仅保留 PDF'}
        </button>
      </div>
      {confirm && (
        <Dialog title="放弃未选摘录？" onClose={() => ask(false)}>
          <span>未选中的 {missed} 条临时摘录将丢失。</span>
          <div className="actions">
            <button className="btn" data-focus onClick={() => ask(false)}>
              继续选择
            </button>
            <button className="btn primary" onClick={save}>
              确认保留
            </button>
          </div>
        </Dialog>
      )}
    </TaskPanel>
  )
}
