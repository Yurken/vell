import { useState } from 'react'
import { Star, Trash2 } from 'lucide-react'
import type { ModelProfile } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { modelLabel, providers } from './profiles'
import type { Profiles } from './useProfiles'

type Props = { state: Profiles; onSelect: (item: ModelProfile) => void }

export function ProfileHistory({ state, onSelect }: Props) {
  const { profiles, remove, favorite, current } = state
  const [target, setTarget] = useState<ModelProfile | 'all'>()
  if (target)
    return (
      <Dialog
        title={target === 'all' ? '清除所有非常用配置？' : '移除此配置？'}
        onClose={() => setTarget(undefined)}
      >
        {target !== 'all' && (
          <p className="quote">
            {modelLabel(target)}
            {target.provider !== 'codex' && (
              <>
                <br />
                {target.baseUrl}
              </>
            )}
          </p>
        )}
        <p className="hint">
          <strong>保存设置后生效。</strong>当前连接、对话和用量记录会保留。
        </p>
        <div className="actions">
          <button className="btn" onClick={() => setTarget(undefined)}>
            返回
          </button>
          <button
            className="btn red"
            onClick={() => {
              remove(target === 'all' ? undefined : target)
              setTarget(undefined)
            }}
          >
            确认移除
          </button>
        </div>
      </Dialog>
    )
  return (
    <>
      <div className="scroller results">
        {!profiles.length && <p className="muted">暂未保存模型配置</p>}
        {profiles.map((item) => (
          <div key={item.id} className="row chat-entry">
            <IconButton
              label={(item.favorite ? '取消常用 ' : '设为常用 ') + modelLabel(item)}
              aria-pressed={!!item.favorite}
              onClick={() => favorite(item)}
            >
              <Star fill={item.favorite ? 'currentColor' : 'none'} />
            </IconButton>
            <button
              className="list-row fill"
              aria-label={'载入配置 ' + modelLabel(item)}
              onClick={() => onSelect(item)}
            >
              <span className="fill">
                <span className="cut">
                  {item.provider === 'codex' && item.model === 'default' ? '默认模型' : item.model}
                  {current?.id === item.id ? ' · 已选' : ''}
                </span>
                {item.provider !== 'codex' && (
                  <span className="cut muted" title={item.baseUrl}>
                    {item.baseUrl}
                  </span>
                )}
                <span className="cut muted">
                  {providers[item.provider]}
                  {item.offline ? ' · 仅本机' : ''}
                  {!item.tools ? ' · 已停用任务工具' : ''}
                </span>
              </span>
              {item.updated > 0 && (
                <time className="muted">{new Date(item.updated).toLocaleDateString()}</time>
              )}
            </button>
            <IconButton label={'移除配置 ' + modelLabel(item)} onClick={() => setTarget(item)}>
              <Trash2 />
            </IconButton>
          </div>
        ))}
      </div>
      {profiles.length > 0 && (
        <div className="row between wrap">
          <span className="hint">配置历史不包含密钥。</span>
          {profiles.some((item) => !item.favorite) && (
            <button className="ghost red" onClick={() => setTarget('all')}>
              清除非常用配置
            </button>
          )}
        </div>
      )}
    </>
  )
}
