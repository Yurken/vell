import { useState } from 'react'
import type { Note, Project } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { noteTitle } from './markdown'
import { description } from './links'
import { impact } from './recovery'

type Props = { project: Project; close: () => void }

export function DeleteNote({ project, note, close, confirm }: Props & { note: Note; confirm: () => void }) {
  const { links, versions, drafts, possible, shared } = impact(project, note)
  const groups = [
    { name: '引用此笔记', items: links },
    { name: '引用此笔记的历史版本', items: versions },
    { name: '使用此笔记的文稿', items: drafts },
    { name: '待确认的同名链接', items: possible },
    { name: '引用相同原文', items: shared },
  ].filter((group) => group.items.length)
  return (
    <TaskPanel title="删除笔记？" onClose={close}>
      <strong className="cut">{noteTitle(note)}</strong>
      {!!groups.length && (
        <div className="nt-impact stack">
          {groups.map(({ name, items }) => (
            <div key={name}>
              <span className="muted">{name}</span>
              {items.map((item, i) => (
                <p key={i}>{item}</p>
              ))}
            </div>
          ))}
        </div>
      )}
      <p className="hint">
        {(links.length > 0 || drafts.length > 0) && <strong>关联将标为已删除，文稿内容和出处保留。</strong>}
        可从“已删除笔记”恢复。
      </p>
      <div className="actions">
        <button data-focus className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" onClick={confirm}>
          删除笔记
        </button>
      </div>
    </TaskPanel>
  )
}

export function DeletedNotes({
  project,
  close,
  recover,
  target,
}: Props & { target?: string; recover: (id: string) => void }) {
  const [id, setId] = useState(target ?? project.deletedNotes?.[0]?.note.id)
  const selected = project.deletedNotes?.find((entry) => entry.note.id === id)?.note
  return (
    <TaskPanel title="已删除笔记" onClose={close}>
      <div className="nt-versions">
        {project.deletedNotes?.map(({ note, deleted }) => (
          <button
            key={note.id}
            className="list-row"
            aria-pressed={id === note.id}
            onClick={() => setId(note.id)}
          >
            <span className="fill cut" title={description(note)}>
              {noteTitle(note)}
            </span>
            <time className="muted">{new Date(deleted).toLocaleString('zh-CN')}</time>
          </button>
        ))}
      </div>
      {selected && (
        <div className="nt-revision" aria-label="笔记预览">
          {selected.text || selected.source?.quote || '空白笔记'}
        </div>
      )}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={!selected} onClick={() => selected && recover(selected.id)}>
          恢复笔记
        </button>
      </div>
    </TaskPanel>
  )
}
