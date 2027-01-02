import { isTauri } from '@tauri-apps/api/core'
import { McpSettings } from '../mcp/McpSettings'
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { TaskPanel, HelpDetails } from '../../shared/ui'
import { currentProject, type Workspace, type EditWorkspace, type Tab } from '../../shared/model'
import { confirmPanel, useRightAssistant, type Mode } from '../codex/session'
import { pages } from './navigation'
import { Privacy } from './Privacy'
import { Shortcuts } from './Shortcuts'
import { initialSidebar, saveInitialSidebar, type SidebarMode } from './sidebarMode'
import { Diagnostics } from './Diagnostics'
import { useAppUpdates } from './appUpdates'
import { QuickSelectionSettings } from '../workspace/QuickSelectionSettings'

type Props = {
  initial: '通用' | 'MCP' | '关于'
  busy: boolean
  workspace: Workspace
  update: EditWorkspace
  onClose: () => void
  configure: () => void
  backup: () => void
}
const tabs = ['通用', '侧栏', '快捷键', '隐私', 'MCP', '关于'] as const
export function Preferences({ initial, busy, workspace, update, onClose, configure, backup }: Props) {
  const [tab, choose] = useState<(typeof tabs)[number]>(initial)
  const installing = useAppUpdates().phase === 'installing'
  const [startup, setStartup] = useState(initialSidebar)
  const [startupError, setStartupError] = useState(false)
  const right = useRightAssistant()
  const [panelError, setPanelError] = useState('')
  function toggle(id: Tab) {
    update((w) => {
      const set = new Set(w.hiddenTabs)
      if (set.has(id)) set.delete(id)
      else set.add(id)
      w.hiddenTabs = Array.from(set)
    })
  }
  return (
    <TaskPanel placement="wide" title="设置" onClose={() => !installing && onClose()}>
      <div className="segments wrap">
        {tabs
          .filter((name) => name !== 'MCP' || isTauri())
          .map((name) => (
            <button key={name} disabled={installing} aria-pressed={name === tab} onClick={() => choose(name)}>
              {name}
            </button>
          ))}
      </div>
      <div className="preferences">
        {tab === '通用' && (
          <div className="pref-group">
            <label className="row pref-row">
              <span className="fill">外观</span>
              <select
                className="field"
                value={workspace.theme}
                onChange={(e) =>
                  update((w) => {
                    w.theme = e.target.value as Workspace['theme']
                  })
                }
              >
                <option value="light">亮色</option>
                <option value="dark">暗色</option>
                <option value="system">跟随系统</option>
              </select>
            </label>
            {isTauri() && (
              <div className="field-group">
                <label className="row pref-row">
                  <span className="fill">右栏助手</span>
                  <select
                    className="field"
                    aria-label="右栏助手"
                    aria-describedby="panel-mode-hint"
                    value={right.mode}
                    onChange={(e) => {
                      setPanelError('')
                      void confirmPanel(currentProject(workspace), e.target.value as Mode)
                        .catch((error: Error) => setPanelError(error.message))
                    }}
                  >
                    <option value="vell">Vell</option>
                    <option value="codex">Codex</option>
                  </select>
                </label>
                <p className="hint" id="panel-mode-hint">
                  {right.mode === 'codex'
                    ? '使用本机 Codex CLI 账号。未登录时请先运行 codex login。'
                    : 'Vell 使用已配置的模型和项目工具。切到 Codex 可编辑代码、运行实验和管理 Git。'}
                </p>
                {right.mode === 'codex' && (
                  <HelpDetails summary="工作目录">
                    优先使用项目已关联的目录。未关联时，自动创建 Code/Workspace。
                  </HelpDetails>
                )}
                {panelError && <p role="alert" className="red">{panelError}</p>}
              </div>
            )}
            <QuickSelectionSettings
              enabled={!!workspace.desktopShortcut}
              selection={workspace.selectionShortcut}
            />
            <div className="field-group">
              <label className="row pref-row">
                <input
                  type="checkbox"
                  aria-describedby="project-read-policy"
                  checked={workspace.autoAllowProjectReads ?? true}
                  onChange={(e) => {
                    const allowed = e.target.checked
                    update((w) => {
                      w.autoAllowProjectReads = allowed
                    })
                  }}
                />
                默认允许 Vell 助手读取项目文件
              </label>
              <p className="hint" id="project-read-policy">
                {workspace.autoAllowProjectReads === false ? (
                  <>
                    每次对话中，远端模型首次查阅项目或关联文件夹前，<strong>会先征求你的同意。</strong>
                  </>
                ) : (
                  <>
                    远端模型可按需读取当前项目和关联文件夹中的内容，<strong>无需确认。</strong>
                  </>
                )}
              </p>
            </div>
            <div className="pref-links">
              <button className="list-row" onClick={configure}>
                <span className="fill">模型与用量</span>
                <ChevronRight />
              </button>
              <button className="list-row" onClick={backup}>
                <span className="fill">备份与恢复</span>
                <ChevronRight />
              </button>
            </div>
          </div>
        )}
        {tab === '侧栏' && (
          <div className="pref-main">
            <label className="row pref-row">
              <span className="fill">启动时的左栏</span>
              <select
                className="field"
                value={startup}
                onChange={(e) => {
                  const mode = e.target.value as SidebarMode
                  try {
                    saveInitialSidebar(mode)
                    setStartup(mode)
                    setStartupError(false)
                  } catch {
                    setStartupError(true)
                  }
                }}
              >
                <option value="compact">单列图标</option>
                <option value="hidden">完全隐藏</option>
                <option value="full">完整侧栏</option>
              </select>
            </label>
            {startupError && <span role="alert">无法保存左栏设置，请检查本机存储权限。</span>}
            <div className="pref-tabs">
              {pages
                .filter(([key]) => key !== 'home')
                .map(([key, label]) => (
                  <label className="row" key={key}>
                    <input
                      type="checkbox"
                      checked={!workspace.hiddenTabs?.includes(key)}
                      onChange={() => toggle(key)}
                    />
                    {label}
                  </label>
                ))}
            </div>
            <div className="row wrap">
              <span className="hint fill">隐藏的页面仍可通过搜索打开。</span>
              <button
                className="ghost"
                onClick={() =>
                  update((w) => {
                    delete w.hiddenTabs
                  })
                }
              >
                全部显示
              </button>
            </div>
          </div>
        )}
        {tab === '快捷键' && (
          <Shortcuts captureEnabled={!!workspace.desktopShortcut} lockEnabled={!!workspace.privacyLock} />
        )}
        {tab === '隐私' && <Privacy policy={workspace.privacyLock} />}
        {tab === 'MCP' && <McpSettings workspace={workspace} />}
        {tab === '关于' && <Diagnostics workspace={workspace} busy={busy || !!right.port} />}
      </div>
    </TaskPanel>
  )
}
