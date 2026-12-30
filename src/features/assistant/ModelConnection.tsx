import { useId, useState } from 'react'
import { Eye, EyeOff, RefreshCw, Star } from 'lucide-react'
import { isTauri } from '@tauri-apps/api/core'
import { IconButton } from '../../shared/ui'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { providers, switchProvider, type Config } from './profiles'
import { localEndpoint } from './shared'
import { ProfileOptions } from './ModelSelector'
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
        <ProfileOptions
          profiles={profiles}
          caption={(item) => {
            const name =
              item.provider === 'codex'
                ? 'Codex CLI · ' + (item.model === 'default' ? '默认模型' : item.model)
                : [item.model, providers[item.provider], item.baseUrl].join(' · ')
            return name + (item.offline ? ' · 仅本机' : '') + (item.tools ? '' : ' · 已停用任务工具')
          }}
        />
      </select>
    </label>
  )
}

function ModelKey({ state }: { state: Profiles }) {
  const [visible, setVisible] = useState(false)
  const id = useId()
  return (
    <div className="model-key">
      <label htmlFor={id}>API 密钥</label>
      <div>
        <input
          id={id}
          className="field"
          type={visible ? 'text' : 'password'}
          value={state.key}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => state.changeKey(e.target.value)}
          placeholder={state.loading ? '读取中…' : undefined}
        />
        <ToolbarIcon
          label={visible ? '隐藏 API 密钥' : '显示 API 密钥'}
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </ToolbarIcon>
      </div>
    </div>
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
  const { settings, change, current, favorite, pinned } = state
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
      <label>
        上下文容量（Token）
        <input
          type="number"
          className="field"
          min={4096}
          max={2097152}
          value={settings.contextWindow ?? ''}
          placeholder={remote || cli ? '默认 32768' : '默认 16384'}
          onChange={(e) =>
            change({ ...settings, contextWindow: e.target.value ? Number(e.target.value) : undefined })
          }
        />
      </label>
      {!cli && (
        <ModelKey key={JSON.stringify([settings.provider, settings.baseUrl, settings.model])} state={state} />
      )}
      <div className="field-group">
        <label className="row">
          <input
            type="checkbox"
            aria-describedby={cli || remote ? 'model-access-hint' : undefined}
            checked={settings.offline}
            onChange={(e) => change({ ...settings, offline: e.target.checked })}
          />
          仅连接本机模型
        </label>
        {(cli || remote) && (
          <p className="hint" id="model-access-hint">
            {settings.offline ? (
              <>
                <strong>{cli ? 'Codex CLI 需要远端模型。' : '当前地址指向远端服务。'}</strong>
                如需连接，请先关闭「仅连接本机模型」。
              </>
            ) : (
              <>
                <strong>远端模型会收到</strong>任务说明、相关历史、你附加的图片和工具按需查阅的内容。
                {cli ? 'Codex CLI 使用隔离会话。' : '新会话不会带入之前的任务。'}
              </>
            )}
          </p>
        )}
      </div>
      <label className="row pref-row">
        <input
          type="checkbox"
          checked={settings.tools !== false}
          onChange={(e) => change({ ...settings, tools: e.target.checked })}
        />
        启用 Vell 任务工具，允许按需查阅授权范围内的资料{isTauri() && '及已授权的 MCP 工具'}
      </label>
      <div className="field-group">
        <label className="row">
          <input
            type="checkbox"
            aria-describedby="model-search-hint"
            checked={settings.allowSearch === true}
            onChange={(e) => change({ ...settings, allowSearch: e.target.checked })}
          />
          允许手动联网检索文献
        </label>
        <p className="hint" id="model-search-hint">
          仅在主动检索时向 Crossref 发送检索词。<strong>本机模型限制不影响此选项。</strong>
        </p>
      </div>
    </>
  )
}
