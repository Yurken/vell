import { useRef, useState } from 'react'
import { FileUp, Search, RefreshCw } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import { Choices } from './DiscoveryChoices'
import { followSearch, savedTerm, unfollowSearch } from './savedSearches'
import type { LibraryProps } from './shared'
import { useDiscovery } from './useDiscovery'

type Props = Pick<LibraryProps, 'project' | 'edit' | 'notify' | 'allowOnline' | 'onSettings'> & {
  onClose: () => void
  initial?: string
}

export function Discovery(props: Props) {
  const { initial, onClose, allowOnline, onSettings } = props
  const [online, setOnline] = useState(
    initial !== undefined || !!allowOnline || !!props.project.savedSearches?.length,
  )
  const [query, setQuery] = useState(initial ?? '')
  const [pasted, setPasted] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const { records, previous, error, loading, readFile, search, parse, reset } = useDiscovery(props)
  const saved = savedTerm(props.project, query)
  const searches = props.project.savedSearches ?? []
  function change(value: string) {
    setQuery(value)
    reset()
  }
  return (
    <Dialog title="发现文献" onClose={onClose}>
      <div className="segments">
        {[true, false].map((remote) => (
          <button
            key={String(remote)}
            disabled={loading}
            aria-pressed={online === remote}
            onClick={() => {
              if (remote !== online) {
                setOnline(remote)
                reset()
              }
            }}
          >
            {remote ? 'Crossref' : 'RIS / BibTeX'}
          </button>
        ))}
      </div>
      {online ? (
        <>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              void search(query)
            }}
          >
            <input
              className="field fill"
              aria-label="检索词"
              data-focus
              value={query}
              placeholder="关键词、题名或 DOI"
              maxLength={500}
              disabled={loading}
              onChange={(e) => change(e.target.value)}
            />
            {allowOnline ? (
              <button type="submit" className="btn primary" disabled={loading || !query.trim()}>
                {saved ? (
                  <>
                    <RefreshCw />
                    刷新 Crossref
                  </>
                ) : (
                  <>
                    <Search />在 Crossref 检索
                  </>
                )}
              </button>
            ) : (
              <button type="button" className="btn" disabled={!onSettings} onClick={onSettings}>
                联网检索设置
              </button>
            )}
          </form>
          <div className="row lib-watch">
            {searches.length > 0 && (
              <select
                className="field fill"
                aria-label="已关注"
                disabled={loading}
                value={saved?.query ?? ''}
                onChange={(e) => change(e.target.value)}
              >
                <option value="">已关注 · {searches.length}</option>
                {searches.map((item) => (
                  <option key={item.query} value={item.query}>
                    {item.query}
                  </option>
                ))}
              </select>
            )}
            {saved?.checked !== undefined && (
              <span className="muted">
                上次检索{' '}
                {new Date(saved.checked).toLocaleString('zh-CN', {
                  month: 'numeric',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
            {saved ? (
              <button
                className="ghost"
                disabled={loading}
                onClick={() => props.edit((p) => unfollowSearch(p, query))}
              >
                取消关注
              </button>
            ) : (
              <button
                className="ghost"
                disabled={loading || !query.trim() || query.trim().length > 500}
                onClick={() => props.edit((p) => followSearch(p, query, records))}
              >
                关注检索
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="row">
            <input
              hidden
              ref={file}
              type="file"
              aria-label="导入书目"
              accept=".ris,.bib,.bibtex"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) {
                  setPasted('')
                  void readFile(f)
                }
                e.target.value = ''
              }}
            />
            <button className="btn" disabled={loading} onClick={() => file.current?.click()}>
              <FileUp />
              选择书目文件
            </button>
            {records && (
              <button className="ghost" onClick={reset}>
                重新粘贴
              </button>
            )}
          </div>
          {!records && (
            <div className="stack">
              <textarea
                data-focus
                className="field"
                rows={5}
                aria-label="书目内容"
                placeholder="粘贴 RIS 或 BibTeX"
                disabled={loading}
                value={pasted}
                onChange={(e) => {
                  setPasted(e.target.value)
                  reset()
                }}
              />
              <div className="actions">
                <button
                  className="btn primary"
                  disabled={!pasted.trim() || loading}
                  onClick={() => void parse(pasted)}
                >
                  预览导入
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {loading && (
        <div className="muted" role="status">
          {online ? '正在检索 Crossref…' : '正在读取书目…'}
        </div>
      )}
      {error && (
        <div role="alert" className="red">
          {error}
        </div>
      )}
      {records && (
        <Choices {...props} records={records} local={!online} previous={saved ? previous : undefined} />
      )}
    </Dialog>
  )
}
