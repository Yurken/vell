import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { LibraryProps } from './shared'
import { feedOf } from './savedSearches'

type Props = Pick<LibraryProps, 'project' | 'allowOnline' | 'onSettings'> & {
  loading: boolean
  open: (query: string) => void
  search: (queries: string[]) => Promise<void>
}

export function checkedAt(time?: number) {
  return time === undefined
    ? '尚未检索'
    : new Date(time).toLocaleString('zh-CN', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
}

export function DiscoveryWatch({ project, loading, open, allowOnline, onSettings, search }: Props) {
  const [chosen, setChosen] = useState<string[]>([])
  const topics = (project.savedSearches ?? []).map((s) => ({ ...s, feed: feedOf(project, s.query) }))
  const failed = topics.filter((s) => s.feed?.failed).map((s) => s.query)
  const all = chosen.length === topics.length
  return (
    <>
      <div className="row lib-watch">
        <span className="muted fill">关注 {topics.length} 个主题</span>
        {allowOnline && (
          <button
            className="ghost"
            disabled={loading}
            onClick={() => setChosen(all ? [] : topics.map((s) => s.query))}
          >
            {all ? '取消全选' : '全选主题'}
          </button>
        )}
      </div>
      <div className="lib-options">
        {topics.map(({ query, checked, feed }) => (
          <div className="list-row lib-feed" key={query}>
            {allowOnline && (
              <input
                type="checkbox"
                className="lib-select"
                disabled={loading}
                checked={chosen.includes(query)}
                aria-label={'检查主题 · ' + query}
                onChange={(e) =>
                  setChosen(e.target.checked ? [...chosen, query] : chosen.filter((term) => term !== query))
                }
              />
            )}
            <button type="button" className="fill" disabled={loading} onClick={() => open(query)}>
              <span className="cut">{query}</span>
              <span className="lib-meta">
                {feed?.failed && <span className="red">检索失败 · </span>}
                {checked ? '上次成功 ' : ''}
                {checkedAt(checked)}
              </span>
            </button>
            <span className={feed?.unread.length ? 'good' : 'muted'}>未读 {feed?.unread.length ?? 0}</span>
          </div>
        ))}
      </div>
      <div className="row wrap lib-watch">
        {allowOnline ? (
          <>
            <span className="muted fill">仅向 Crossref 发送检索词</span>
            {failed.length > 0 && (
              <button
                className="btn"
                disabled={loading}
                title={failed.join('、')}
                onClick={() => void search(failed)}
              >
                重试失败项 · {failed.length}
              </button>
            )}
            <button
              className="btn primary"
              disabled={!chosen.length || loading}
              onClick={() => void search(chosen)}
            >
              <RefreshCw />
              检查更新 · {chosen.length}
            </button>
          </>
        ) : (
          <button className="btn" disabled={!onSettings} onClick={onSettings}>
            联网检索设置
          </button>
        )}
      </div>
    </>
  )
}
