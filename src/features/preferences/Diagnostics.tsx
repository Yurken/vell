import { useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { ExternalLink } from 'lucide-react'
import { version } from '../../../package.json'
import { download } from '../../shared/files'
import { openResource } from '../tools/useTools'
import type { Workspace } from '../../shared/model'

const repo = 'https://github.com/Yurken/vell'
export function diagnostics(workspace: Workspace) {
  const platform = /Mac/.test(navigator.platform)
    ? 'macOS'
    : /Win/.test(navigator.platform)
      ? 'Windows'
      : '其他'
  return [
    'Vell ' + version,
    '运行环境 · ' + platform + ' · ' + (isTauri() ? '桌面版' : '浏览器'),
    '工作区格式 · ' + workspace.schema,
    '模型接口 · ' + workspace.settings.provider,
    '仅本机模型 · ' + (workspace.settings.offline ? '开启' : '关闭'),
    '文献检索 · ' + (workspace.settings.allowSearch ? '允许' : '关闭'),
    '外观 · ' + { light: '亮色', dark: '暗色', system: '跟随系统' }[workspace.theme],
  ].join('\n')
}

export function Diagnostics({ workspace }: { workspace: Workspace }) {
  const [preview, show] = useState(false)
  const [error, set] = useState('')
  const open = (path: string) => {
    void openResource(repo + path).catch(() => set('无法打开链接，请检查默认浏览器。'))
  }
  return (
    <div className="pref-main">
      <div className="pref-group">
        <strong>Vell {version}</strong>
        <button className="list-row" onClick={() => open('/releases')}>
          <span className="fill">查看发布版本</span>
          <ExternalLink />
        </button>
        <button className="list-row" onClick={() => open('/issues/new')}>
          <span className="fill">在 GitHub 反馈问题</span>
          <ExternalLink />
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="pref-group">
        <button className="list-row" aria-expanded={preview} onClick={() => show(!preview)}>
          {preview ? '收起诊断信息' : '预览诊断信息'}
        </button>
        {preview && (
          <>
            <textarea
              aria-label="本机诊断信息"
              rows={8}
              readOnly
              className="field"
              value={diagnostics(workspace)}
            />
            <div className="actions">
              <button className="btn" onClick={() => download('Vell-诊断.txt', diagnostics(workspace))}>
                导出诊断信息
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
