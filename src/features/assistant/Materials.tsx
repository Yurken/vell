import { MaterialPicker } from './MaterialPicker'
import { useMemo, useState } from 'react'
import { Dialog } from '../../shared/ui'
import type { Project, EditProject, Workspace } from '../../shared/model'
import { activeMaterials, materialConflicts, projectMaterials, toggleMaterial, type Material } from './shared'
import type { Assistant } from './useAssistant'
import { requestOnly } from './materialScope'
import { MemoryList } from './Memory'
import { appendAttachments, type ChatFiles } from './chatFiles'
import { FileMaterials } from './FileMaterials'
import { modelDestination } from './profiles'
import { ScopePreview } from './ScopePreview'

type Props = {
  incoming?: ChatFiles
  project: Project
  settings: Workspace['settings']
  assistant: Assistant
  edit: EditProject
  onClose: () => void
}

export function Materials({ incoming, project, assistant: a, settings, edit, onClose }: Props) {
  const items = useMemo(() => projectMaterials(project), [project])
  const [pending, setSelected] = useState(() =>
    incoming ? appendAttachments(a.materials, incoming.items) : a.materials,
  )
  const selected = useMemo(() => activeMaterials(project, pending), [project, pending])
  const issues = useMemo(() => materialConflicts(project, selected, items), [project, selected, items])
  const [tab, setTab] = useState(
    incoming ? '文件' : a.materials.length || a.include ? '范围预览' : '项目资料',
  )
  const [history, setHistory] = useState(project.assistantHistory !== false)
  const [page, setPage] = useState(a.include)
  const isolated = requestOnly(project, selected)
  const count = selected.length + Number(page)
  const [reading, setReading] = useState(false)
  const disabled =
    !!issues.size ||
    reading ||
    (!!incoming && !selected.some((item) => !a.materials.some((previous) => previous.id === item.id)))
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
    if (disabled) return
    a.setMaterials(selected)
    if (!page && a.include) a.setInclude(false)
    if (history !== (project.assistantHistory !== false))
      edit((p) => {
        p.assistantHistory = history
      })
    onClose()
    if (incoming) a.focusInput()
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
      <MaterialPicker
        shown={tab === '项目资料'}
        items={items}
        runs={project.runs}
        selected={selected}
        issues={issues}
        toggle={toggle}
      />
      {tab === '项目记忆' && (
        <MemoryList
          items={project.assistantMemories ?? []}
          edit={edit}
          selected={selected}
          toggle={toggle}
          invalidate={invalidate}
        />
      )}
      {tab === '文件' && (
        <FileMaterials
          pdfs={incoming?.pdfs}
          papers={project.papers}
          selected={selected}
          toggle={toggle}
          onReading={setReading}
          allowProjectRange={settings.tools !== false}
          add={(items) =>
            setSelected((current) => {
              const byId = new Map(current.map((m) => [m.id, m]))
              for (const item of items) byId.set(item.id, item)
              return [...byId.values()]
            })
          }
        />
      )}
      {tab === '范围预览' && (
        <>
          <p className="muted scope-label">
            {settings.provider === 'codex' ? modelDestination(settings) : settings.baseUrl || '尚未选择模型'}
          </p>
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
        <button className="btn primary" onClick={apply} disabled={disabled}>
          确认范围
        </button>
      </div>
    </Dialog>
  )
}
