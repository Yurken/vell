import { useMemo, useState } from 'react'
import type { ModelProfile } from '../../shared/model'
import { Dialog, WarningNote } from '../../shared/ui'
import { modelLabel, providers, type ModelEndpoint } from './profiles'
import { localEndpoint } from './shared'
import type { ModelSwitch } from './useModelSwitch'

function label(profile: ModelEndpoint) {
  return (localEndpoint(profile.baseUrl) ? '本地 · ' : '') + modelLabel(profile)
}

export function ProfileOptions({
  profiles,
  caption,
}: {
  profiles: ModelProfile[]
  caption: (profile: ModelProfile) => string
}) {
  return [true, false].map((favorite) => {
    const group = profiles.filter((p) => !!p.favorite === favorite)
    return (
      group.length > 0 && (
        <optgroup key={String(favorite)} label={favorite ? '常用' : '最近使用'}>
          {group.map((p) => (
            <option key={p.id} value={p.id}>
              {caption(p)}
            </option>
          ))}
        </optgroup>
      )
    )
  })
}

export function ModelOptions({
  models,
  alternatives = false,
}: {
  models: ModelSwitch
  alternatives?: boolean
}) {
  const { options, current } = models
  const next = alternatives ? undefined : models.next
  const caption = useMemo(() => {
    const names = new Map(options.map((p) => [p, label(p)]))
    const counts = new Map<string, number>()
    for (const name of names.values()) counts.set(name, (counts.get(name) ?? 0) + 1)
    return (p: ModelProfile) => {
      const name = names.get(p)!
      const prefix = !next ? '' : p === current ? '本轮 · ' : p.id === next.id ? '下轮 · ' : ''
      if (p === current || p.provider === 'codex' || counts.get(name) === 1) return prefix + name
      return prefix + [name, providers[p.provider], p.baseUrl].join(' · ')
    }
  }, [options, current, next])
  return (
    <ProfileOptions
      profiles={alternatives ? options.filter((p) => p !== current) : options}
      caption={caption}
    />
  )
}

export function ConsentNotice({ target }: { target: ModelProfile }) {
  return (
    <WarningNote title={`切换到 ${modelLabel(target)} 将关闭「仅连接本机模型」。`}>
      下次执行任务时，任务说明和当前会话的近期上下文会发送至
      {target.provider === 'codex' ? ' Codex CLI' : ' ' + target.baseUrl}。
    </WarningNote>
  )
}

export function ModelSelector({
  models,
  ready,
  disabled,
  onSwitched,
}: {
  models: ModelSwitch
  ready: boolean
  disabled: boolean
  onSwitched: () => void
}) {
  const { current, settings, options, running, next } = models
  const [requested, request] = useState<ModelProfile>()
  const name = ready ? label(settings) : '未连接模型'
  const destination = ready
    ? settings.provider === 'codex'
      ? name
      : name + ' · ' + settings.baseUrl
    : '选择已保存的模型或管理模型'
  const title = next
    ? '本轮使用 ' + name + '，下轮使用 ' + label(next)
    : running
      ? '本轮使用 ' + name + '，可提前选择下轮模型'
      : destination
  function switchTo(target: ModelProfile, consent = false) {
    if (disabled) return
    if (!consent && models.requiresConsent(target)) return request(target)
    request(undefined)
    try {
      models.choose(target, consent)
      onSwitched()
    } catch (error) {
      models.notify((error as Error).message)
    }
  }
  return (
    <div className="fill">
      <select
        className="model"
        aria-label="切换模型"
        title={title}
        disabled={disabled || (!!running && !options.some((p) => p !== current))}
        value={next?.id ?? current?.id ?? ''}
        onChange={(e) => {
          const target = options.find((p) => p.id === e.target.value)
          if (next && (target === current || e.target.value === 'cancel')) {
            models.cancel()
            onSwitched()
          } else if (target) switchTo(target)
          else if (!running) models.configure()
        }}
      >
        {!current && (
          <option value="" disabled>
            {name}
          </option>
        )}
        <ModelOptions models={models} />
        {next && <option value="cancel">撤销切换</option>}
        {!running && <option value="manage">管理模型…</option>}
      </select>
      {requested && (
        <Dialog title="切换模型" onClose={() => request(undefined)}>
          <ConsentNotice target={requested} />
          <div className="actions">
            <button className="btn" data-focus onClick={() => request(undefined)}>
              取消
            </button>
            <button className="btn primary" disabled={disabled} onClick={() => switchTo(requested, true)}>
              允许并切换
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
