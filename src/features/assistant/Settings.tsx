import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import type { Workspace } from '../../shared/model'

type Config = Workspace['settings']
type Props = {
  initial: Config
  apiKey: string
  apply: (settings: Config, key: string) => void
  onClose: () => void
}
export function Settings({ initial, apiKey, apply, onClose }: Props) {
  const [settings, set] = useState(initial)
  const [key, setKey] = useState(apiKey)
  const [error, setError] = useState('')
  function save() {
    const baseUrl = settings.baseUrl.trim()
    if (baseUrl) {
      try {
        const url = new URL(baseUrl)
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
        if (!local && settings.offline) {
          setError('仅本机模式下，请填写本机地址。')
          return
        }
        if (
          url.username ||
          url.password ||
          url.search ||
          url.hash ||
          !(url.protocol === 'https:' || (local && url.protocol === 'http:'))
        )
          throw Error()
      } catch {
        setError('请使用 HTTPS 或本机地址，不要在地址中填写凭据或参数。')
        return
      }
    }
    apply({ ...settings, model: settings.model.trim(), baseUrl }, key.trim())
    onClose()
  }
  return (
    <Dialog title="模型设置" onClose={onClose}>
      <label>
        接口
        <select
          className="field"
          value={settings.provider}
          onChange={(e) => set({ ...settings, provider: e.target.value as Config['provider'] })}
        >
          <option value="openai">OpenAI Chat Completions 及兼容接口</option>
          <option value="anthropic">Anthropic Messages</option>
          <option value="responses">OpenAI Responses</option>
        </select>
      </label>
      <label>
        服务地址
        <input
          data-focus
          type="url"
          className="field"
          placeholder="http://127.0.0.1:11434/v1"
          value={settings.baseUrl}
          onChange={(e) => {
            set({ ...settings, baseUrl: e.target.value })
            setKey('')
          }}
        />
      </label>
      <label>
        模型
        <input
          className="field"
          value={settings.model}
          placeholder="模型标识"
          onChange={(e) => set({ ...settings, model: e.target.value })}
        />
      </label>
      <label>
        API 密钥
        <input
          className="field"
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          autoComplete="off"
          placeholder="仅本次启动有效"
        />
      </label>
      <label className="row">
        <input
          type="checkbox"
          checked={settings.offline}
          onChange={(e) => set({ ...settings, offline: e.target.checked })}
        />
        仅连接本机模型
      </label>
      <label className="row">
        <input
          type="checkbox"
          checked={settings.tools !== false}
          onChange={(e) => set({ ...settings, tools: e.target.checked })}
        />
        允许模型按需读取所选原文、提出文稿建议
      </label>
      {!settings.offline && <p>发送时，所选服务会收到问题和指定材料。可在侧栏关闭历史对话。</p>}
      <label className="row">
        <input
          type="checkbox"
          checked={settings.allowSearch === true}
          onChange={(e) => set({ ...settings, allowSearch: e.target.checked })}
        />
        允许手动联网检索文献
      </label>
      <p className="muted">仅在你主动检索时向 Crossref 发送检索词。此设置独立于本机模型限制。</p>
      {error && (
        <p className="red" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button className="btn primary" onClick={save}>
          保存设置
        </button>
      </div>
    </Dialog>
  )
}
