import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import type { Project } from '../../shared/model'
import type { InsertItem } from './shared'

export type Row = InsertItem & { key: number }
export function previewRows(items?: InsertItem[]): Row[] | undefined {
  return items?.map((x, key) => ({
    ...x,
    key,
    figure: x.figure ?? (!!x.source?.rect && !x.source.textRegion),
  }))
}
export function BatchPreview({
  project,
  items,
  change,
}: {
  project: Project
  items: Row[]
  change: (rows: Row[]) => void
}) {
  function move(i: number, offset: number) {
    const next = items.slice()
    const [item] = next.splice(i, 1)
    next.splice(i + offset, 0, item)
    change(next)
  }
  function patch(index: number, fields: Partial<InsertItem>) {
    change(items.map((item, i) => (i === index ? { ...item, ...fields } : item)))
  }
  return (
    <div className="stack">
      {items.map((item, i) => {
        const s = item.source
        const paper = project.papers.find((p) => p.id === s?.paperId)
        const note = project.notes.find((n) => n.id === item.noteId)
        const web = item.web ?? note?.web
        const run = project.runs.find((r) => r.id === item.runId)
        const label = s
          ? (paper?.title ?? '原件缺失') + ' · 第 ' + s.page + ' 页'
          : web
            ? '网页 · ' + web.title
            : item.label || run?.name || note?.text.split('\n')[0] || '资料'
        return (
          <div key={item.key}>
            <div className="row">
              <span className="muted fill cut" title={label}>
                {i + 1} · {label}
              </span>
              <IconButton label={'上移第 ' + (i + 1) + ' 段'} disabled={!i} onClick={() => move(i, -1)}>
                <ChevronUp />
              </IconButton>
              <IconButton
                label={'下移第 ' + (i + 1) + ' 段'}
                disabled={i === items.length - 1}
                onClick={() => move(i, 1)}
              >
                <ChevronDown />
              </IconButton>
              <IconButton
                label={'移出第 ' + (i + 1) + ' 段'}
                disabled={items.length < 2}
                onClick={() => change(items.filter((_, n) => n !== i))}
              >
                <X />
              </IconButton>
            </div>
            <textarea
              className="field"
              rows={3}
              aria-label={'第 ' + (i + 1) + ' 段预览'}
              value={item.text}
              onChange={(e) => patch(i, { text: e.target.value })}
            />
            {web && web.quote !== item.text && (
              <details>
                <summary>查看网页摘录</summary>
                <blockquote className="quote">{web.quote}</blockquote>
              </details>
            )}
            {s?.quote && s.quote !== item.text && (
              <details>
                <summary>查看原文</summary>
                <blockquote className="quote">{s.quote}</blockquote>
              </details>
            )}
            {s?.rect && !s.textRegion && (
              <label className="row">
                <input
                  type="checkbox"
                  checked={item.figure}
                  onChange={(e) => patch(i, { figure: e.target.checked })}
                />
                附上框选图片
              </label>
            )}
            {((s && !paper) || (item.noteId && !note) || (item.runId && !run)) && (
              <p role="alert">关联资料已移除，请重新选择。</p>
            )}
          </div>
        )
      })}
    </div>
  )
}
