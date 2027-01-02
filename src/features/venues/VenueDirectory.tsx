import { Pencil, Plus, Star } from 'lucide-react'
import { TaskPanel, IconButton } from '../../shared/ui'
import { scopes, views, type VenueScope, type VenueView } from './directory'
import { kindLabels } from './shared'
import { useVenueDirectory, type DirectoryProps } from './useVenueDirectory'
import { Deadline, Details, VenueComparison } from './VenueDetails'
import { VenueEditor } from './VenueEditor'
import './venues.css'

export function VenueDirectory(props: DirectoryProps) {
  return <DirectoryContent key={props.project.id} {...props} />
}

function DirectoryContent(props: DirectoryProps) {
  const {
    navigation,
    dismiss,
    view,
    setView,
    scope,
    setScope,
    query,
    setQuery,
    shown,
    selected,
    clear,
    toggle,
    save,
    remove,
    today,
    overlay,
    setOverlay,
    follow,
    select,
    error,
    hasEntries,
    clearPicks,
  } = useVenueDirectory(props)
  const close = () => setOverlay(undefined)
  return (
    <>
      <TaskPanel placement="wide" title="刊会目录" onClose={dismiss}>
        <div className="stack venues">
          <div className="row wrap">
            <div className="segments">
              {(Object.keys(views) as VenueView[]).map((key) => (
                <button key={key} aria-pressed={view === key} onClick={() => setView(key)}>
                  {views[key]}
                </button>
              ))}
            </div>
            <div className="fill" />
            <button className="btn" onClick={() => setOverlay({ type: 'editor' })}>
              <Plus />
              添加刊会
            </button>
          </div>
          <div className="row">
            <input
              type="search"
              className="field fill"
              aria-label="搜索刊会"
              data-focus
              value={query}
              placeholder="搜索刊会、备注或文献"
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              className="field"
              aria-label="刊会筛选"
              value={scope}
              onChange={(e) => setScope(e.target.value as VenueScope)}
            >
              {(Object.keys(scopes) as VenueScope[]).map((key) => (
                <option key={key} value={key}>
                  {scopes[key]}
                </option>
              ))}
            </select>
          </div>
          {error && (
            <span role="alert" className="red">
              {error}
            </span>
          )}
          <div className="venues-list">
            {!shown.length && (
              <div className="empty">
                {!hasEntries
                  ? '暂无刊会'
                  : view === 'related' && !query && scope === 'all'
                    ? '项目文献中还没有刊会信息。'
                    : '未找到匹配的刊会'}
                {(view !== 'all' || query || scope !== 'all') && (
                  <button className="link" onClick={clear}>
                    清除筛选
                  </button>
                )}
              </div>
            )}
            {shown.map((row) => {
              const { venue, key } = row
              return (
                <div key={key} className="list-row">
                  <input
                    type="checkbox"
                    aria-label={'比较 · ' + venue.name}
                    checked={selected.includes(row)}
                    onChange={() => toggle(row)}
                  />
                  <div className="fill">
                    <div className="venues-text">{venue.name}</div>
                    {(venue.kind || venue.deadline) && (
                      <div className="row wrap muted">
                        {venue.kind && <span>{kindLabels[venue.kind]}</span>}
                        <Deadline venue={venue} today={today} />
                      </div>
                    )}
                    <Details row={row} navigation={overlay?.type === 'compare' ? undefined : navigation} />
                  </div>
                  <div className="row venues-actions">
                    <IconButton
                      label={(venue.followed ? '取消关注' : '关注') + ' · ' + venue.name}
                      aria-pressed={!!venue.followed}
                      onClick={() => follow(row)}
                    >
                      <Star fill={venue.followed ? 'currentColor' : 'none'} />
                    </IconButton>
                    <IconButton
                      label={'编辑 · ' + venue.name}
                      onClick={() => setOverlay({ type: 'editor', row })}
                    >
                      <Pencil />
                    </IconButton>
                    <button className="btn" aria-label={'选择 · ' + venue.name} onClick={() => select(venue)}>
                      选择
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="row wrap">
            <span className="muted fill">{shown.length} 个刊会</span>
            {!!selected.length && (
              <button className="ghost" onClick={clearPicks}>
                清除选择
              </button>
            )}
            <button
              className="btn primary"
              disabled={selected.length < 2}
              onClick={() => setOverlay({ type: 'compare' })}
            >
              比较{selected.length ? ' · ' + selected.length : ''}
            </button>
          </div>
        </div>
        {overlay?.type === 'editor' && (
          <VenueEditor row={overlay.row} today={today} save={save} remove={remove} close={close} />
        )}
      </TaskPanel>
      {overlay?.type === 'compare' && (
        <VenueComparison
          rows={selected}
          today={today}
          choose={select}
          close={close}
          navigation={navigation}
        />
      )}
    </>
  )
}
