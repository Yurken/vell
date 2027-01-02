import { useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import type { Note } from '../../shared/model'
import { anchorLinks, indexNotes } from './links'
import { restoreVersion, sameContent, saveVersion } from './history'
import type { NotesProps } from './shared'
import { premiseText } from './premises'

type Props = Pick<NotesProps, 'edit' | 'notify'> & { note: Note; close: () => void }

export function NoteHistory({ note, edit, notify, close }: Props) {
  const [label, setLabel] = useState('')
  const [id, setId] = useState(note.versions?.[0]?.id)
  const selected = note.versions?.find((v) => v.id === id)
  function save() {
    edit((p) => {
      const target = p.notes.find((n) => n.id === note.id)
      if (!target) return
      anchorLinks(target, indexNotes(p.notes))
      saveVersion(target, label)
    })
    notify('已保存笔记版本')
    close()
  }
  function recover() {
    if (!selected) return
    let applied = false
    edit((p) => {
      applied = restoreVersion(p, note.id, selected.id)
    })
    notify(applied ? '已恢复笔记内容' : '该版本已变更，请重新选择')
    close()
  }
  return (
    <TaskPanel title="笔记版本" onClose={close}>
      <div className="row">
        <input
          data-focus
          className="field fill"
          aria-label="版本名称"
          placeholder="版本名称（可选）"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && note.text.trim()) save()
          }}
        />
        <button className="btn primary" onClick={save} disabled={!note.text.trim()}>
          保存版本
        </button>
      </div>
      {!selected ? (
        <p className="empty">暂无历史版本</p>
      ) : (
        <>
          <div className="nt-versions">
            {note.versions?.map((version, i) => (
              <button
                key={version.id}
                className="list-row"
                aria-pressed={version.id === selected.id}
                onClick={() => setId(version.id)}
              >
                <span className="fill cut">
                  {version.label || (version.automatic ? '自动草稿' : '版本 ' + (note.versions!.length - i))}
                </span>
                <time className="muted">{new Date(version.created).toLocaleString('zh-CN')}</time>
              </button>
            ))}
          </div>
          <div className="nt-revision" aria-label="版本预览">
            {selected.text || '空白笔记'}
            {selected.premises && '\n\n' + premiseText(selected.premises)}
          </div>
          <div className="actions">
            <span className="fill muted">
              {sameContent(note, selected) ? '与当前内容一致' : '恢复前会保留当前草稿'}
            </span>
            <button className="btn" disabled={sameContent(note, selected)} onClick={recover}>
              恢复此版本
            </button>
          </div>
        </>
      )}
    </TaskPanel>
  )
}
