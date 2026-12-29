import { duplicateRunNames } from '../experiments/runNames'
import { useMemo, useState } from 'react'
import { Dialog } from '../../shared/ui'
import type { Project, EditProject, Workspace } from '../../shared/model'
import { activeMaterials, materialConflicts, projectMaterials, toggleMaterial, type Material } from './shared'
import type { Assistant } from './useAssistant'
import { MemoryList } from './Memory'
import { FileMaterials } from './FileMaterials'
import { ScopePreview } from './ScopePreview'

type Props = {
  project: Project
  settings: Workspace['settings']
  assistant: Assistant
  edit: EditProject
  onClose: () => void
}

export function Materials({ project, assistant: a, settings, edit, onClose }: Props) {
  const items = useMemo(() => projectMaterials(project), [project])
  const names = useMemo(() => duplicateRunNames(project.runs), [project.runs])
  function optionLabel(item: Material) {
    const name = item.originRunId && names.get(item.originRunId)
    return name ? '实验 · ' + name : item.label
  }
  const [query, setQuery] = useState('')
  const [pending, setSelected] = useState(a.materials)
  const selected = activeMaterials(project, pending)
  const issues = materialConflicts(project, selected, items)
  const [tab, setTab] = useState(a.materials.length || a.include ? '范围预览' : '项目资料')
  const [history, setHistory] = useState(project.assistantHistory !== false)
  const [page, setPage] = useState(a.include)
  const match = query.trim().toLowerCase()
  const visible = items.filter((item) => (item.label + '\n' + item.text).toLowerCase().includes(match))
  const isolated = project.assistantDraftOnly || selected.some((item) => !!item.study || !!item.matrix)
  const count = selected.length + Number(page)
  function remove(item: Material) {
    setSelected(selected.filter((other) => other.id !== item.id))
  }
  function toggle(item: Material) {
    setSelected(toggleMaterial(selected, item))
  }
  function invalidate(id: string) {
    setSelected(selected.filter((item) => item.memoryId !== id))
    if (a.materials.some((item) => item.memoryId === id)) {
      a.setMaterials(a.materials.filter((item) => item.memoryId !== id))
    }
  }
  function apply() {
    if (issues.size) return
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
        <div className="segments wrap">
          {['项目资料', '项目记忆', '文件', '范围预览'].map((name) => (
            <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
              {name}
              {name === '范围预览' && ' · ' + count}
            </button>
          ))}
        </div>
      </div>
      {tab === '项目资料' && (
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
                  aria-label={optionLabel(item)}
                  checked={!issues.has(item.id) && selected.some((s) => s.id === item.id)}
                  onChange={() => toggle(item)}
                />
                <span className="fill">
                  <span className="cut">
                    {optionLabel(item)}
                    {issues.has(item.id) && ' · 已变更'}
                  </span>
                  <span className="muted cut">{item.text}</span>
                </span>
              </label>
            ))}
          </div>
        </>
      )}
      {tab === '项目记忆' && (
        <MemoryList
          items={project.assistantMemories ?? []}
          edit={edit}
          selected={selected}
          toggle={toggle}
          invalidate={invalidate}
        />
      )}
      {tab === '文件' && <FileMaterials papers={project.papers} selected={selected} toggle={toggle} />}
      {tab === '范围预览' && (
        <>
          <p className="muted scope-label">{settings.baseUrl || '尚未选择模型'}</p>
          <ScopePreview
            project={project}
            assistant={a}
            settings={settings}
            history={!isolated && history}
            page={page}
            items={selected}
            issues={issues}
            onRemove={remove}
            onRemovePage={() => setPage(false)}
          />
        </>
      )}
      <div className="row wrap">
        <label className="row">
          <input
            type="checkbox"
            disabled={isolated}
            checked={!isolated && history}
            onChange={(e) => setHistory(e.target.checked)}
          />
          附带当前对话最近六轮
        </label>
        <div className="fill" />
        {!!issues.size && tab !== '范围预览' && (
          <button className="ghost" onClick={() => setTab('范围预览')}>
            查看失效资料 · {issues.size}
          </button>
        )}
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button className="btn primary" onClick={apply} disabled={!!issues.size}>
          确认范围
        </button>
      </div>
    </Dialog>
  )
}
