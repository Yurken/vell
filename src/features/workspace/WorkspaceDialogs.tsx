import { useState } from 'react'
import { BookOpen, Check } from 'lucide-react'
import { TabIcon } from './Navigation'
import { useFullText } from '../search/useFullText'
import {
  currentProject,
  createProject,
  type Workspace,
  type EditWorkspace,
  type Project,
} from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { find, type Hit } from './shared'
export function SearchDialog({
  project,
  onPick,
  onClose,
}: {
  project: Project
  onPick: (hit: Hit) => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [include, setInclude] = useState(false)
  const scan = useFullText(project, include ? q : '')
  const hits = [...find(project, q), ...(include ? scan.hits : [])]
  return (
    <Dialog title="搜索项目" onClose={onClose}>
      <input
        data-focus
        className="field"
        type="search"
        placeholder="搜索项目内容或前往页面"
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          scan.resume()
        }}
        onKeyDown={(e) => {
          if (!e.nativeEvent.isComposing && e.key === 'Enter' && hits.length) {
            e.preventDefault()
            onPick(hits[0])
          }
        }}
      />
      {!!project.papers.length && (
        <div className="row wrap">
          <label className="row">
            <input
              type="checkbox"
              checked={include}
              onChange={(e) => {
                setInclude(e.target.checked)
                scan.resume()
              }}
            />
            检索 PDF 全文
          </label>
          {include && q.trim() && (
            <>
              <span className="quiet">
                {scan.hits.length >= scan.cap
                  ? '已显示前 ' + scan.cap + ' 页'
                  : '已检索 ' + scan.done + '/' + project.papers.length + ' 篇'}
                {scan.failed > 0 ? ' · 无法读取 ' + scan.failed + ' 篇' : ''}
              </span>
              {scan.running && (
                <button className="ghost" onClick={scan.stop}>
                  停止
                </button>
              )}
            </>
          )}
        </div>
      )}
      <div className="scroller results">
        {hits.map((hit, i) => (
          <button className="list-row" key={i} onClick={() => onPick(hit)}>
            <TabIcon id={hit.tab} />
            <span className="cut fill">{hit.title}</span>
            <span className="muted cut" style={{ maxWidth: '47%' }} title={hit.category}>
              {hit.category}
            </span>
          </button>
        ))}
        {!hits.length && !scan.running && <p className="muted">未找到匹配的资料</p>}
      </div>
    </Dialog>
  )
}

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
