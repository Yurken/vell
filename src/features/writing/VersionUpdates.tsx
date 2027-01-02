import { useState } from 'react'
import { currentDraft, type EditProject, type Project, type Source } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { applyUpdates, updates } from './versionEvidence'
import { VersionCitation } from './VersionSources'

type Props = {
  project: Project
  edit: EditProject
  close: () => void
  done: () => void
  open?: (s: Source) => void
}

export function VersionUpdates({ project, edit, close, done, open }: Props) {
  const draft = currentDraft(project)
  const [review] = useState(() => updates(project, draft))
  const [selected, choose] = useState<string[]>([])
  const [failed, fail] = useState(false)
  function save() {
    let success = false
    edit((p) => {
      success = applyUpdates(p, review, selected)
    })
    if (success) done()
    else fail(true)
  }
  return (
    <TaskPanel title="更新版本依据" onClose={close}>
      <div className="v-update scroller results">
        {review.rows.map((row) => (
          <div className="stack" key={row.key}>
            <label className="row wrap">
              <input
                type="checkbox"
                checked={selected.includes(row.key)}
                disabled={!!row.issue}
                onChange={(e) =>
                  choose(e.target.checked ? [...selected, row.key] : selected.filter((k) => k !== row.key))
                }
              />
              <span className="fill">
                {row.kind} · {row.title}
              </span>
              <span className="muted">第 {row.paragraphs.join('、')} 段</span>
            </label>
            <div>版本 · {row.saved}</div>
            {row.savedSource && (
              <VersionCitation
                recover={false}
                project={project}
                historic
                source={row.savedSource}
                paper={draft.frozenPapers?.find((f) => f.id === row.savedSource?.paperId)}
                openSource={open}
              />
            )}
            {row.latest && <div>当前 · {row.latest}</div>}
            {row.latestSource && (
              <VersionCitation
                recover={false}
                project={project}
                source={row.latestSource}
                openSource={open}
              />
            )}
            {row.issue && <span className="muted">{row.issue}，保留版本记录</span>}
          </div>
        ))}
      </div>
      <p className="hint">选中的引用将跟随当前记录。保留更新前版本，正文不变。</p>
      {failed && (
        <div className="red" role="alert">
          文稿或记录已变化，请重新核对。
        </div>
      )}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" onClick={save} disabled={!selected.length || failed}>
          确认更新{selected.length ? ' ' + selected.length + ' 项' : ''}
        </button>
      </div>
    </TaskPanel>
  )
}
