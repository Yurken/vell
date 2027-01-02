import { useState } from 'react'
import type { EvidenceTarget } from '../research/planEvidence'
import { DiscoveryResolution } from './DiscoveryResolution'
import { discoveryResume, type DiscoveryResume } from './discoveryResume'
import { entries } from './records'
import { DiscoveryTabs, type DiscoveryTab } from './DiscoveryTabs'
import { usePlanDiscovery } from './usePlanDiscovery'
import { PlanPapers } from '../research/PlanPapers'
import { Search, RefreshCw } from 'lucide-react'
import { TaskPanel } from '../../shared/ui'
import { ImportBibliography } from './ImportBibliography'
import { Choices } from './DiscoveryChoices'
import { checkedAt, DiscoveryWatch } from './DiscoveryWatch'
import { feedOf, followSearch, savedTerm, unfollowSearch } from './savedSearches'
import type { LibraryProps } from './shared'
import { useDiscovery } from './useDiscovery'

type Props = Pick<
  LibraryProps,
  'project' | 'edit' | 'notify' | 'allowOnline' | 'onSettings' | 'go' | 'retainDiscovery'
> & {
  onClose: () => void
  initial?: string
  resume?: DiscoveryResume
  target?: EvidenceTarget
  onOpenResult?: (paperId: string) => void
}

export function Discovery(props: Props) {
  const { initial, resume, onClose, allowOnline, onSettings, project, edit } = props
  const searches = project.savedSearches ?? []
  const [tab, setTab] = useState<DiscoveryTab>(
    resume?.tab ?? (initial !== undefined || allowOnline || searches.length ? 'online' : 'file'),
  )
  const [query, setQuery] = useState(initial ?? savedTerm(project, project.activeSearch ?? '')?.query ?? '')
  const task = useDiscovery(props, resume)
  const { previous, error, progress, search, reset, stop } = task
  const loading = !!progress
  const saved = (tab === 'online' && savedTerm(project, query)) || undefined
  const feed = saved && feedOf(project, saved.query)
  const records = saved ? (saved.checked !== undefined ? feed?.records : undefined) : task.records
  const plan = usePlanDiscovery(props, stop, (paperId, position) => {
    if (records)
      props.retainDiscovery?.(
        paperId,
        discoveryResume(query, tab === 'file', records, position, !!saved, previous),
      )
  })
  function change(value: string, remember = true) {
    setQuery(value)
    reset()
    if (remember) {
      const current = savedTerm(project, value)
      if (current && current.query !== project.activeSearch)
        edit((p) => {
          p.activeSearch = current.query
        })
    }
  }
  return (
    <TaskPanel placement="wide"
      title="发现文献"
      onClose={() => {
        stop()
        onClose()
      }}
    >
      <DiscoveryTabs
        project={project}
        fromPlan={!!props.target}
        tab={tab}
        loading={loading}
        change={(t) => {
          setTab(t)
          reset()
        }}
      />
      {!plan.valid && (
        <span className="red" role="alert">
          目标计划已变更，请从计划重新查找依据。
        </span>
      )}
      <DiscoveryResolution plan={plan} project={project} edit={edit} notify={props.notify} />
      {tab === 'project' ? (
        <PlanPapers papers={entries(project)} open={plan.select} />
      ) : tab === 'online' ? (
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
              onChange={(e) => change(e.target.value, false)}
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
            {!!searches.length && (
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
              <span className="muted">上次检索 {checkedAt(saved.checked)}</span>
            )}
            {saved ? (
              <button
                className="ghost"
                disabled={loading}
                title="移除此检索及其缓存，保留已加入项目的文献"
                onClick={() => {
                  reset()
                  edit((p) => unfollowSearch(p, query))
                }}
              >
                取消关注
              </button>
            ) : (
              <button
                className="ghost"
                disabled={loading || !query.trim() || query.trim().length > 500}
                title="在项目内保留检索结果，仅手动检查更新"
                onClick={() => edit((p) => followSearch(p, query, records, task.picked))}
              >
                关注检索
              </button>
            )}
            {feed?.failed && !error && !loading && <span className="red">上次更新失败</span>}
          </div>
        </>
      ) : tab === 'watch' ? (
        <DiscoveryWatch
          {...props}
          loading={loading}
          search={search}
          open={(q) => {
            change(q)
            setTab('online')
          }}
        />
      ) : (
        <ImportBibliography {...task} />
      )}
      {loading && (
        <div className="row">
          <span className="muted fill" role="status">
            {progress}
          </span>
          {tab !== 'file' && (
            <button className="ghost" onClick={stop}>
              停止检索
            </button>
          )}
        </div>
      )}
      {error && (
        <div role="alert" className="red">
          {error}
        </div>
      )}
      {records && !loading && tab !== 'project' && (
        <Choices
          {...props}
          key={saved?.query ?? tab}
          records={records}
          resume={
            resume && resume.tab === tab && (resume.records === records || (saved && resume.query === query))
              ? resume
              : undefined
          }
          resolve={plan.resolve}
          continuePair={!!props.target}
          initialSelection={tab === 'online' ? task.picked : undefined}
          local={tab === 'file'}
          feed={feed}
          onSelection={tab === 'online' ? task.setPicked : undefined}
          previous={saved ? previous : undefined}
        />
      )}
    </TaskPanel>
  )
}
