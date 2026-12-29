import { Star } from 'lucide-react'
import { isTauri } from '@tauri-apps/api/core'
import { IconButton } from '../../shared/ui'
import { providers, type Config } from './profiles'
import { localEndpoint } from './shared'
import type { Profiles } from './useProfiles'

function QuickSwitch({ state }: { state: Profiles }) {
  const { profiles, current, choose } = state
  if (!profiles.length) return null
  return (
    <label>
      切换配置
      <select
        aria-label="切换配置"
        className="field"
        value={current?.id ?? ''}
        onChange={(e) => {
          const item = profiles.find((profile) => profile.id === e.target.value)
          if (item) choose(item)
        }}
      >
        <option disabled value="">
          选择已保存的模型
        </option>
        {[true, false].map((favorite) => {
          const options = profiles.filter((p) => !!p.favorite === favorite)
          return (
            options.length > 0 && (
              <optgroup key={String(favorite)} label={favorite ? '常用' : '最近使用'}>
                {options.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.model} · {providers[item.provider]} · {item.baseUrl}
                    {item.offline ? ' · 仅本机' : ''}
                    {item.tools ? '' : ' · 仅文本'}
                  </option>
                ))}
              </optgroup>
            )
          )
        })}
      </select>
    </label>
  )
}

function SystemKey({ state }: { state: Profiles }) {
  const { key, mode, chooseMode, settings } = state
  if (!isTauri() || !settings.baseUrl.trim() || !settings.model.trim()) return null
  const typed = !!key.trim()
  return (
    <>
      <div className="row wrap">
        <label className="row fill">
          <input
            type="checkbox"
            checked={typed ? mode === 'store' : mode === 'use'}
            onChange={(event) => chooseMode(event.target.checked ? (typed ? 'store' : 'use') : 'session')}
          />
          {typed ? '在本机记住密钥' : '使用已存密钥'}
        </label>
        {!typed && (
          <button className="link" onClick={() => chooseMode(mode === 'delete' ? 'session' : 'delete')}>
            {mode === 'delete' ? '取消删除' : '删除已存密钥'}
          </button>
        )}
      </div>
      {mode === 'store' && (
        <span className="muted">保存到系统钥匙串或凭据管理器，替换此配置的已存密钥。</span>
      )}
      {mode === 'delete' && (
        <span className="red" role="status">
          保存设置时将从本机删除当前接口、地址和模型的密钥。
        </span>
      )}
    </>
  )
}

export function ModelConnection({ state }: { state: Profiles }) {
  const { settings, change, key, changeKey, cleared, current, favorite, pinned } = state
  const remote = !!settings.baseUrl && !localEndpoint(settings.baseUrl)
  return (
    <>
      <QuickSwitch state={state} />
      <label>
        接口
        <select
          aria-label="接口"
          className="field"
          value={settings.provider}
          onChange={(e) => change({ ...settings, provider: e.target.value as Config['provider'] })}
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
          onChange={(e) => change({ ...settings, baseUrl: e.target.value })}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <div className="row model-name">
        <label className="fill">
          模型
          <input
            className="field"
            value={settings.model}
            onChange={(e) => change({ ...settings, model: e.target.value })}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <IconButton
          label={pinned ? '取消常用模型' : '设为常用模型'}
          aria-pressed={!!pinned}
          disabled={!settings.baseUrl.trim() || !settings.model.trim()}
          onClick={() => favorite(current)}
        >
          <Star fill={pinned ? 'currentColor' : 'none'} />
        </IconButton>
      </div>
      <label>
        API 密钥
        <input
          className="field"
          type="password"
          value={key}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => changeKey(e.target.value)}
          placeholder={state.mode === 'use' ? '使用本机已存密钥' : '仅本次启动有效'}
        />
      </label>
      <SystemKey state={state} />
      {cleared && (
        <span role="status" className="muted">
          服务地址或接口已更改，需重新填写密钥。
        </span>
      )}
      <label className="row">
        <input
          type="checkbox"
          checked={settings.offline}
          onChange={(e) => change({ ...settings, offline: e.target.checked })}
        />
        仅连接本机模型
      </label>
      {remote && (
        <p className="muted">
          {settings.offline
            ? '当前仅允许本机连接。若要使用远端模型，请先关闭上方限制。'
            : '发送时，所选服务会收到问题与指定材料。可在侧栏关闭历史对话。'}
        </p>
      )}
      <label className="row">
        <input
          type="checkbox"
          checked={settings.tools !== false}
          onChange={(e) => change({ ...settings, tools: e.target.checked })}
        />
        允许模型读取所选原文、提出文稿建议{isTauri() && '、调用已授权的 MCP 工具'}
      </label>
      <label className="row">
        <input
          type="checkbox"
          checked={settings.allowSearch === true}
          onChange={(e) => change({ ...settings, allowSearch: e.target.checked })}
        />
        允许手动联网检索文献
      </label>
      <p className="muted">仅在你主动检索时向 Crossref 发送检索词。此设置独立于本机模型限制。</p>
    </>
  )
}
