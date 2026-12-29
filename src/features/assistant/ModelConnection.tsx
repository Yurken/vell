import { RefreshCw, Star } from 'lucide-react'
import { isTauri } from '@tauri-apps/api/core'
import { IconButton } from '../../shared/ui'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { providers, switchProvider, type Config } from './profiles'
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
                    {item.provider === 'codex'
                      ? 'Codex CLI · ' + (item.model === 'default' ? '默认模型' : item.model)
                      : [item.model, providers[item.provider], item.baseUrl].join(' · ')}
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

function CodexModel({ state }: { state: Profiles }) {
  const { settings, change, codex } = state
  const choices = new Set(codex.status?.models ?? [])
  if (settings.model) choices.add(settings.model)
  choices.delete('default')
  return (
    <select
      aria-label="模型"
      className="field"
      value={settings.model}
      disabled={!codex.ready}
      onChange={(e) => change({ ...settings, model: e.target.value })}
    >
      <option value="default">
        默认模型{codex.status?.defaultModel && ' · ' + codex.status.defaultModel}
      </option>
      {[...choices].map((id) => (
        <option key={id} value={id}>
          {id}
        </option>
      ))}
    </select>
  )
}

export function ModelConnection({ state }: { state: Profiles }) {
  const { settings, change, key, changeKey, cleared, current, favorite, pinned } = state
  const cli = settings.provider === 'codex'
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
          onChange={(e) => change(switchProvider(settings, e.target.value as Config['provider']))}
        >
          <option value="codex">Codex CLI</option>
          <option value="openai">OpenAI Chat Completions 及兼容接口</option>
          <option value="anthropic">Anthropic Messages</option>
          <option value="responses">OpenAI Responses</option>
        </select>
      </label>
      {cli && !settings.offline && (
        <div className="row">
          <span role="status" className="fill">
            {state.codex.note}
          </span>
          <ToolbarIcon label="重新检测 Codex" disabled={!state.codex.refresh} onClick={state.codex.refresh}>
            <RefreshCw />
          </ToolbarIcon>
        </div>
      )}
      {!cli && (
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
      )}
      <div className="row model-name">
        <label className="fill">
          模型
          {cli ? (
            <CodexModel state={state} />
          ) : (
            <input
              className="field"
              value={settings.model}
              onChange={(e) => change({ ...settings, model: e.target.value })}
              autoComplete="off"
              spellCheck={false}
            />
          )}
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
      {!cli && (
        <>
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
        </>
      )}
      <label className="row">
        <input
          type="checkbox"
          checked={settings.offline}
          onChange={(e) => change({ ...settings, offline: e.target.checked })}
        />
        仅连接本机模型
      </label>
      {cli ? (
        <p className="muted">
          {settings.offline
            ? 'Codex CLI 使用远端模型，请先关闭上方限制。'
            : '通过 Codex CLI 的隔离会话向远端模型发送问题与指定材料。需要支持此功能的新版 CLI。'}
        </p>
      ) : (
        remote && (
          <p className="muted">
            {settings.offline
              ? '当前仅允许本机连接。若要使用远端模型，请先关闭上方限制。'
              : '发送时，所选服务会收到问题与指定材料。可在侧栏关闭历史对话。'}
          </p>
        )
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
