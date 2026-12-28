import { useState } from 'react'
import { X } from 'lucide-react'
import { Dialog, IconButton } from '../../shared/ui'
import type { Project, EditProject, Workspace } from '../../shared/model'
import { projectMaterials, recentMessages, type Material } from './shared'
import type { Assistant } from './useAssistant'

type Props = {
  project: Project
  settings: Workspace['settings']
  assistant: Assistant
  edit: EditProject
  onClose: () => void
}

export function Materials({ project, assistant: a, settings, edit, onClose }: Props) {
  const [items] = useState(() => projectMaterials(project))
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(a.materials)
  const [preview, setPreview] = useState(!!a.materials.length || a.include)
  const [history, setHistory] = useState(project.assistantHistory !== false)
  const [page, setPage] = useState(a.include)
  const recent = recentMessages(project)
  const match = query.trim().toLowerCase()
  const visible = items.filter((item) => (item.label + '\n' + item.text).toLowerCase().includes(match))
  const count = selected.length + Number(page)
  const destination = settings.baseUrl || '尚未选择模型'
  function remove(item: Material) {
    setSelected(selected.filter((other) => other.id !== item.id))
  }
  function apply() {
    a.setMaterials(selected)
    if (!page && a.include) a.setInclude(false)
    if (history !== (project.assistantHistory !== false))
      edit((p) => {
        p.assistantHistory = history
      })
    onClose()
  }

  return (
    <Dialog title="本次资料" onClose={onClose}>
      <div className="row between wrap">
        <div className="segments">
          <button aria-pressed={!preview} onClick={() => setPreview(false)}>
            项目资料
          </button>
          <button aria-pressed={preview} onClick={() => setPreview(true)}>
            范围预览 · {count}
          </button>
        </div>
        <span className="cut muted" title={destination}>
          {settings.offline ? '仅本机' : destination}
        </span>
      </div>
      {!preview ? (
        <>
          <input
            className="field"
            type="search"
            data-focus
            aria-label="查找项目资料"
            placeholder="查找笔记、实验、段落或审稿意见"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="scroller results">
            {!visible.length && (
              <p className="muted">{items.length ? '没有匹配的资料' : '当前项目暂无可选资料'}</p>
            )}
            {visible.map((item) => (
              <label key={item.id} className="list-row material-option">
                <input
                  type="checkbox"
                  aria-label={item.label}
                  checked={selected.some((s) => s.id === item.id)}
                  onChange={(e) => (e.target.checked ? setSelected([...selected, item]) : remove(item))}
                />
                <span className="fill">
                  <span className="cut">{item.label}</span>
                  <span className="muted cut">{item.text}</span>
                </span>
              </label>
            ))}
          </div>
        </>
      ) : (
        <div className="scroller results stack">
          {!count && <p className="muted">未附资料</p>}
          {page && (
            <div>
              <div className="row">
                <strong className="fill cut">{a.pageLabel}</strong>
                <IconButton label="移除原文" onClick={() => setPage(false)}>
                  <X />
                </IconButton>
              </div>
              <p className="quote">{a.context || '此页没有可用的文字'}</p>
            </div>
          )}
          {selected.map((item) => (
            <div key={item.id}>
              <div className="row">
                <strong className="fill cut" title={item.label}>
                  {item.label}
                </strong>
                <IconButton label={'移除 ' + item.label} onClick={() => remove(item)}>
                  <X />
                </IconButton>
              </div>
              <p className="quote">{item.text}</p>
            </div>
          ))}
          {history && recent.length > 0 && (
            <details>
              <summary>将附带的对话 · {recent.length} 轮</summary>
              {recent.map((m, i) => (
                <div key={i} className="scope-history">
                  <p>{m.question}</p>
                  <p className="quote">{m.answer}</p>
                </div>
              ))}
            </details>
          )}
        </div>
      )}
      <div className="row wrap">
        <label className="row">
          <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} />
          附带当前对话最近六轮
        </label>
        <div className="fill" />
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button className="btn primary" onClick={apply}>
          确认范围
        </button>
      </div>
    </Dialog>
  )
}
