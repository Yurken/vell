import { useState, useEffect } from 'react'
import type { Project, EditProject, Source } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import type { PaperCopy } from './globalPapers'
import { ReadingChoices, describe } from './ReadingChoices'
import {
  previewReading,
  bringReading,
  type ReadingPreview,
  type ReadingReceipt,
  type ReadingItem,
} from './readingTransfer'

type Props = {
  target: Project
  copies: PaperCopy[]
  initial: string
  names: Map<string, string>
  edit: EditProject
  close: () => void
  open: (source?: Source) => void
}
type Receipt = ReadingReceipt & { items: ReadingItem[] }
type EditorProps = Omit<Props, 'copies' | 'initial' | 'names'> & {
  from: PaperCopy
  finish: (reply: Receipt) => void
}

function usePreview(target: Project, { paper, project }: PaperCopy) {
  const [state, set] = useState<{ target: Project; origin: Project; data?: ReadingPreview; error?: string }>()
  useEffect(() => {
    let live = true
    void previewReading(target, project, paper.id).then(
      (data) => {
        if (live) set({ target, origin: project, data })
      },
      (e: unknown) => {
        if (live) set({ target, origin: project, error: e instanceof Error ? e.message : '无法核对记录' })
      },
    )
    return () => {
      live = false
    }
  }, [target, project, paper.id])
  return state?.target === target && state.origin === project ? state : undefined
}
function Editor({ from, target, close, edit, open, finish }: EditorProps) {
  const state = usePreview(target, from)
  const [selection, select] = useState<{ preview: ReadingPreview; keys: Set<string> }>()
  const [error, report] = useState('')
  if (state?.error) return <p role="alert">{state.error}</p>
  const preview = state?.data
  if (!preview) return <p role="status">正在核对阅读记录…</p>
  const selected = selection?.preview === preview ? selection.keys : new Set<string>()
  const active = target.papers.some((f) => f.id === from.paper.id)
  const removed = target.removedPapers?.some((row) => row.paper.id === from.paper.id)
  function apply(data: ReadingPreview) {
    edit((p) => {
      const result = bringReading(p, from.project, data, selected)
      if (typeof result === 'string') report(result)
      else finish({ ...result, items: data.items.filter((i) => selected.has(i.key)) })
    })
  }
  return (
    <>
      <ReadingChoices
        items={preview.items}
        selected={selected}
        change={(keys) => select({ preview, keys })}
        open={active ? open : undefined}
      />
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={!selected.size} onClick={() => apply(preview)}>
          {active ? '带入所选' : removed ? '恢复文献并带入' : '加入文献并带入'}
        </button>
      </div>
    </>
  )
}

export function ReadingTransferDialog({ copies, initial, names, ...props }: Props) {
  const [id, choose] = useState(initial)
  const [done, finish] = useState<Receipt>()
  const { target, close, open } = props
  const from = copies.find((c) => c.project.id === id)
  return (
    <TaskPanel placement="wide" title="带入阅读记录" onClose={close}>
      {done ? (
        <>
          <div role="status">
            {done.added ? '已加入文献，' : done.restored ? '已恢复文献，' : ''}已带入 {done.count} 条记录
          </div>
          <div className="scroller results">
            {done.items.map((item) => {
              const { label, text } = describe(item)
              return (
                <button
                  key={item.key}
                  className="list-row"
                  onClick={() => open(item.kind === 'progress' ? undefined : item.source)}
                >
                  <span className="muted">{label}</span>
                  <span className="cut fill">{text}</span>
                  <span className="link">打开第 {item.source.page} 页</span>
                </button>
              )
            })}
          </div>
          <div className="actions">
            <button className="btn" onClick={close}>
              完成
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="row gl-origin">
            <label className="row fill">
              来源
              {copies.length > 1 ? (
                <select
                  className="field fill"
                  aria-label="来源项目"
                  value={id}
                  onChange={(e) => choose(e.target.value)}
                >
                  {copies.map(({ project }) => (
                    <option key={project.id} value={project.id}>
                      {names.get(project.id)}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="cut">{names.get(id)}</span>
              )}
            </label>
            <span className="muted">→</span>
            <span className="cut fill">{names.get(target.id)}</span>
          </div>
          {from ? (
            <>
              <div className="gl-title cut" title={from.paper.fileName}>
                {[from.paper.title, from.paper.authors, from.paper.year].filter(Boolean).join(' · ')}
              </div>
              <Editor key={id} {...props} from={from} finish={finish} />
            </>
          ) : (
            <p role="alert">来源项目或文献已变更，请重新选择。</p>
          )}
        </>
      )}
    </TaskPanel>
  )
}
