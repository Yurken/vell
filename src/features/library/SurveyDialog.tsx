import { useRef, useState } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { currentDraft } from '../../shared/model'
import { Cite, Dialog, IconButton } from '../../shared/ui'
import { columns, type LibraryProps } from './shared'
import { CellEvidence } from './CellEvidence'
import { updateReview, writeSurvey, type Finding } from './survey'

export function SurveyDialog({
  controls,
  rows,
  onClose,
}: {
  controls: LibraryProps
  rows: Finding[]
  onClose: () => void
}) {
  const { project, edit, notify, go, openSource } = controls
  const current = currentDraft(project)
  const [target, setTarget] = useState('new')
  const [title, setTitle] = useState(project.name + ' · 文献综述')
  const [issue, setIssue] = useState('')
  const editing = useRef<string | undefined>(undefined)
  function apply() {
    let accepted = false
    edit((p) => {
      accepted = writeSurvey(p, rows, target, title)
    })
    if (!accepted) {
      setIssue('选中内容或文稿有变动，请重新预览。')
      return
    }
    onClose()
    go('write')
    notify('已写入 ' + rows.length + ' 段及对应引用')
  }
  return (
    <Dialog title="综述预览" onClose={onClose}>
      <div className="segments">
        <button aria-pressed={target === 'new'} onClick={() => setTarget('new')}>
          新建文稿
        </button>
        <button aria-pressed={target === current.id} onClick={() => setTarget(current.id)}>
          加入现稿
        </button>
      </div>
      {target === 'new' ? (
        <label>
          文稿标题
          <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
      ) : (
        <span className="muted lib-title">追加至《{current.title}》末尾</span>
      )}
      <div className="lib-options lib-preview stack">
        {rows.map(({ paperId, field, text, source, noteId }, index) => {
          const paper = project.papers.find((p) => p.id === paperId)!
          const update = (change: { selected?: boolean; paragraph?: string }, checkpoint = true) =>
            edit((p) => updateReview(p, paperId, field, change, checkpoint))
          return (
            <div key={paperId + field} className="stack">
              <div className="row">
                <span className="muted">{columns[field]}</span>
                <Cite project={project} source={source} onOpen={openSource} />
                <div className="fill" />
                {text !== paper[field] && (
                  <IconButton label="恢复表格内容" onClick={() => update({ paragraph: undefined })}>
                    <RotateCcw />
                  </IconButton>
                )}
                <IconButton label="移出预览" onClick={() => update({ selected: false })}>
                  <X />
                </IconButton>
              </div>
              <textarea
                className="field"
                rows={3}
                aria-label={'第 ' + (index + 1) + ' 段'}
                value={text}
                onBlur={() => {
                  editing.current = undefined
                }}
                onChange={(e) => {
                  const key = paperId + field
                  update({ paragraph: e.target.value }, editing.current !== key)
                  editing.current = key
                }}
              />
              <details className="lib-excerpts">
                <summary>核对原句</summary>
                <CellEvidence
                  project={project}
                  paper={paper}
                  version={{ text, source, noteId }}
                  open={openSource}
                />
              </details>
            </div>
          )
        })}
      </div>
      {!rows.length && <p className="muted">未选择结论。</p>}
      {issue && (
        <span role="alert" className="red">
          {issue}
        </span>
      )}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          返回对比表
        </button>
        <button
          className="btn primary"
          disabled={!rows.length || rows.some((r) => !r.text.trim()) || (target === 'new' && !title.trim())}
          onClick={apply}
        >
          {target === 'new' ? '创建文稿' : '追加到现稿'} · {rows.length} 段
        </button>
      </div>
    </Dialog>
  )
}
