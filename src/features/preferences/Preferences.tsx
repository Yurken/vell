import { isTauri } from '@tauri-apps/api/core'
import { McpSettings } from '../mcp/McpSettings'
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import type { Workspace, EditWorkspace, Tab } from '../../shared/model'
import { pages } from './navigation'
import { Privacy } from './Privacy'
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
const tabs = ['通用', '侧栏', '隐私', 'MCP', '关于'] as const
export function Preferences({ initialMcp, workspace, update, onClose, configure, backup }: Props) {
  const [tab, choose] = useState<(typeof tabs)[number]>(initialMcp ? 'MCP' : '通用')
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
      <div className="segments">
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
        {tab === '隐私' && <Privacy policy={workspace.privacyLock} />}
        {tab === 'MCP' && <McpSettings workspace={workspace} />}
        {tab === '关于' && <Diagnostics workspace={workspace} />}
      </div>
    </Dialog>
  )
}
