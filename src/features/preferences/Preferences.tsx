import { isTauri } from '@tauri-apps/api/core'
import { McpSettings } from '../mcp/McpSettings'
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import type { Workspace, EditWorkspace, Tab } from '../../shared/model'
import { pages } from './navigation'
import { Privacy } from './Privacy'
import { Shortcuts } from './Shortcuts'
import { initialSidebar, saveInitialSidebar, type SidebarMode } from './sidebarMode'
import { Diagnostics } from './Diagnostics'
import { QuickSelectionSettings } from '../workspace/QuickSelectionSettings'

type Props = {
  initialMcp?: boolean
  workspace: Workspace
  update: EditWorkspace
  onClose: () => void
  configure: () => void
  backup: () => void
}
const tabs = ['通用', '侧栏', '快捷键', '隐私', 'MCP', '关于'] as const
export function Preferences({ initialMcp, workspace, update, onClose, configure, backup }: Props) {
  const [tab, choose] = useState<(typeof tabs)[number]>(initialMcp ? 'MCP' : '通用')
  const [startup, setStartup] = useState(initialSidebar)
  const [startupError, setStartupError] = useState(false)
  function toggle(id: Tab) {
    update((w) => {
      const set = new Set(w.hiddenTabs)
      if (set.has(id)) set.delete(id)
      else set.add(id)
      w.hiddenTabs = Array.from(set)
    })
  }
  return (
    <Dialog title="设置" onClose={onClose}>
      <div className="segments wrap">
        {tabs
          .filter((name) => name !== 'MCP' || isTauri())
          .map((name) => (
            <button key={name} aria-pressed={name === tab} onClick={() => choose(name)}>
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
            <QuickSelectionSettings
              enabled={!!workspace.desktopShortcut}
              selection={workspace.selectionShortcut}
            />
            <div>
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
              <p className="muted" id="project-read-policy">
                远端模型可按需获取当前项目和关联文件夹中的内容。关闭后，每次对话首次查阅时会询问。
              </p>
            </div>
            <button className="list-row" onClick={configure}>
              <span className="fill">模型与用量</span>
              <ChevronRight />
            </button>
            <button className="list-row" onClick={backup}>
              <span className="fill">备份与恢复</span>
              <ChevronRight />
            </button>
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
              <span className="muted fill">隐藏的页面仍可通过搜索打开。</span>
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
        {tab === '关于' && <Diagnostics workspace={workspace} />}
      </div>
    </Dialog>
  )
}
