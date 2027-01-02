import { useState } from 'react'
import type { Project, EditProject, Prepare, Workspace, Go, Tab } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { DraftManager } from '../writing/DraftManager'
import { CaptureDialog } from '../workspace/CaptureDialog'
import { DroppedBibliography } from '../library/DroppedBibliography'
import { importNotes, markdownNote } from '../notes/useMarkdownFiles'
import { DroppedExperiment } from './DroppedExperiment'
import { useInitialFile } from './useInitialFile'
import type { Drop } from './files'

type Props = {
  drop: Drop
  close: () => void
  go: Go
  project: Project
  edit: EditProject
  prepare: Prepare
  workspace: Workspace
  blocked: boolean
  temporaryKey?: string
  notify: (message: string) => void
}
export function DropDialog(props: Props) {
  const { drop, project, edit, notify, go, close, workspace, blocked } = props
  const { file } = drop
  const [target, choose] = useState(drop.target)
  const finish =
    (tab: Tab) =>
    (changed = false) => {
      close()
      if (changed) go(tab)
    }
  switch (target) {
    case 'references':
      return <DroppedBibliography file={file} {...{ project, edit, notify }} close={finish('papers')} />
    case 'draft':
      return <DraftManager initial={file} project={project} edit={edit} close={finish('write')} />
    case 'experiment':
      return <DroppedExperiment file={file} {...{ project, edit, notify }} close={finish('experiments')} />
    case 'image':
    case 'web':
      return (
        <CaptureDialog
          {...{ workspace, blocked }}
          temporaryKey={props.temporaryKey}
          image={target === 'image' ? file : undefined}
          webFile={target === 'web' ? file : undefined}
          prepare={props.prepare}
          onClose={close}
        />
      )
    case 'text':
      return <TextFile {...props} choose={choose} />
  }
}

function TextFile({
  drop: { file },
  project,
  edit,
  go,
  close,
  notify,
  choose,
}: Props & { choose: (target: Drop['target']) => void }) {
  const [preview, show] = useState<ReturnType<typeof markdownNote>>()
  const [error, fail] = useState('')
  const txt = /\.txt$/i.test(file.name)
  useInitialFile(file, async (f) => {
    try {
      const note = markdownNote(f.name, await f.arrayBuffer())
      if (!note.text.trim()) throw Error('文件为空。')
      show(note)
    } catch (e) {
      fail(e instanceof Error ? e.message : '文件读取失败。')
    }
  })
  function save() {
    if (!preview) return
    edit((p) => {
      const { first, count } = importNotes(p, [preview])
      p.noteId = first
      if (!count) notify('已打开相同笔记')
    })
    close()
    go('notes')
  }
  return (
    <TaskPanel title="导入文本" onClose={close}>
      <div className="row">
        <span className="cut fill">{file.name}</span>
        <span className="muted cut">{project.name}</span>
      </div>
      {error ? (
        <span role="alert">{error}</span>
      ) : preview ? (
        <>
          <textarea
            className="field"
            readOnly
            rows={7}
            aria-label="文件预览"
            value={preview.text.slice(0, 3000)}
          />
          {preview.text.length > 3000 && <span className="hint">仅预览前 3000 字</span>}
          <div className="actions">
            {txt && (
              <button className="btn" onClick={() => choose('experiment')}>
                作为实验日志
              </button>
            )}
            {txt && (
              <button className="btn" onClick={() => choose('draft')}>
                作为文稿
              </button>
            )}
            <button className="btn primary" onClick={save}>
              存为笔记
            </button>
          </div>
        </>
      ) : (
        <span className="muted">正在读取…</span>
      )}
    </TaskPanel>
  )
}
