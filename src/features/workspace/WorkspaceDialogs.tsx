import { useState } from 'react'
import { BookOpen, Check } from 'lucide-react'
import { currentProject, createProject, type Workspace, type EditWorkspace } from '../../shared/model'
import { Dialog } from '../../shared/ui'
export function ProjectDialog({
  workspace,
  update,
  onClose,
  blocked,
}: {
  workspace: Workspace
  update: EditWorkspace
  onClose: () => void
  blocked: boolean
}) {
  const [name, setName] = useState('')
  const p = currentProject(workspace)
  function select(id?: string) {
    update((w) => {
      if (id) w.active = id
      else {
        const project = createProject(name.trim())
        w.projects.unshift(project)
        w.active = project.id
      }
    })
    onClose()
  }
  return (
    <Dialog title="项目" onClose={onClose}>
      <div className="scroller results">
        {workspace.projects.map((item) => (
          <button key={item.id} className="list-row" disabled={blocked} onClick={() => select(item.id)}>
            <BookOpen />
            <span className="cut fill">{item.name}</span>
            {p.id === item.id && <Check />}
          </button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!blocked && name.trim()) select()
        }}
      >
        <input
          data-focus
          className="field fill"
          aria-label="项目名称"
          maxLength={90}
          placeholder="新项目名称"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn primary" disabled={blocked || !name.trim()}>
          新建项目
        </button>
      </form>
      {blocked && <p>请先停止当前任务或等待导入完成。</p>}
    </Dialog>
  )
}
