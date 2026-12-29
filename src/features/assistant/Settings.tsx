import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import { ModelConnection } from './ModelConnection'
import { ProfileHistory } from './ProfileHistory'
import { ModelUsage } from './ModelUsage'
import { useProfiles, type SettingsProps } from './useProfiles'

const tabs = ['连接', '配置历史', '模型用量'] as const

export function Settings(props: SettingsProps) {
  const [tab, setTab] = useState<(typeof tabs)[number]>('连接')
  const state = useProfiles(props)
  const close = () => {
    if (!state.busy) props.onClose()
  }
  return (
    <Dialog title="模型设置" onClose={close}>
      <div className="stack" inert={state.busy}>
        <div className="row">
          <div className="segments">
            {tabs.map((name) => (
              <button key={name} aria-pressed={name === tab} onClick={() => setTab(name)}>
                {name}
              </button>
            ))}
          </div>
        </div>
        {tab === '连接' && <ModelConnection state={state} />}
        {tab === '配置历史' && (
          <ProfileHistory
            state={state}
            onSelect={(item) => {
              state.choose(item)
              setTab('连接')
            }}
          />
        )}
        {tab === '模型用量' && <ModelUsage workspace={props.workspace} />}
      </div>
      {state.error && (
        <p className="red" role="alert">
          {state.error}
        </p>
      )}
      <div className="actions">
        <button className="btn" disabled={state.busy} onClick={close}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={state.busy || !state.canSave}
          onClick={() => {
            setTab('连接')
            void state.save()
          }}
        >
          {state.busy ? '正在保存…' : state.mode === 'delete' ? '删除密钥并保存设置' : '保存设置'}
        </button>
      </div>
    </Dialog>
  )
}
