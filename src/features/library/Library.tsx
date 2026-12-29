import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { FolderInput, Files, LibraryBig, Plus, SearchCheck } from 'lucide-react'
import { IconButton, Title } from '../../shared/ui'
import { MetadataDialog } from './LibraryDialogs'
import { EntryRow } from './EntryRow'
import { Matrix } from './Matrix'
import { effectiveSelection, groupExcerpts, type LibraryProps } from './shared'
import { entries, statusOf, type Entry } from './records'
import type { Candidate } from './types'
import { LibraryControls } from './LibraryControls'
import { topicIndex } from './topics'
import { filterEntries } from './organization'
import { versionIndex } from './merge'
import { Pager } from './Pager'
import { useLibraryPage } from './useLibraryPage'
import { firstPage } from './pagination'
import './library.css'

const PairDialog = lazy(() => import('./RecordDialogs').then((m) => ({ default: m.PairDialog })))
const ScreeningDialog = lazy(() => import('./RecordDialogs').then((m) => ({ default: m.ScreeningDialog })))
const Duplicates = lazy(() => import('./Duplicates').then((m) => ({ default: m.Duplicates })))
const Discovery = lazy(() => import('./Discovery').then((m) => ({ default: m.Discovery })))
const FolderDialog = lazy(() => import('../imports/FolderDialog'))
const VersionReviewDialog = lazy(() => import('./VersionReviewDialog'))
type DialogState =
  | { type: 'review'; pair: import('./versionReview').VersionPair }
  | { type: 'folder' }
  | { type: 'duplicates' }
  | { type: 'pair'; item: Candidate }
  | { type: 'screen' | 'metadata'; item: Entry }
  | { type: 'discover'; request?: LibraryProps['discover'] }

export function Library(props: LibraryProps) {
  const { project, go, edit, onImport, notify, onGlobal, discover, onDiscoverClosed } = props
  const {
    papers,
    candidates,
    topics,
    comparisonIds,
    paperVersions,
    filter,
    libraryTopic,
    libraryFilter,
    librarySort,
  } = project
  const unread = project.discoveryFeeds?.reduce((n, feed) => n + feed.unread.length, 0) ?? 0
  const [dialog, setDialog] = useState<DialogState>()
  const close = () => setDialog(undefined)
  useEffect(() => {
    if (!discover) return
    setDialog({ type: 'discover', request: discover })
    onDiscoverClosed?.()
  }, [discover, onDiscoverClosed])
  const pair = (item: Candidate) => setDialog({ type: 'pair', item })
  const excerpts = useMemo(() => groupExcerpts(project.notes), [project.notes])
  const selected = useMemo(
    () => effectiveSelection({ papers, candidates, comparisonIds }),
    [papers, candidates, comparisonIds],
  )
  const items = useMemo(() => [...(candidates ?? []), ...papers], [candidates, papers])
  const index = useMemo(() => topicIndex(topics, items), [topics, items])
  const versions = useMemo(() => versionIndex({ papers, paperVersions }), [papers, paperVersions])
  const matches = useMemo(
    () =>
      filterEntries(
        { papers, candidates, filter, libraryTopic, libraryFilter, librarySort },
        excerpts,
        index,
      ),
    [papers, candidates, filter, libraryTopic, libraryFilter, librarySort, excerpts, index],
  )
  const available = useMemo(() => matches.filter((item) => statusOf(item) !== 'excluded'), [matches])
  const { visible, host, pager } = useLibraryPage(matches, 'papers', props)
  function toggle(id: string) {
    edit((p) => {
      const ids = effectiveSelection(p)
      if (ids.has(id)) ids.delete(id)
      else ids.add(id)
      p.comparisonIds = [...ids]
    })
  }
  function compare() {
    if (!selected.size)
      edit((p) => {
        p.comparisonIds = available.map((item) => item.id)
        firstPage(p, 'matrix')
      })
    go('matrix')
  }
  const rows = useMemo(
    () => items.filter((item) => (selected.size ? selected.has(item.id) : statusOf(item) !== 'excluded')),
    [items, selected],
  )
  return (
    <div className="page lib-root" ref={host}>
      {project.view === 'matrix' ? (
        <Matrix items={rows} excerpts={excerpts} controls={props} onPair={pair} />
      ) : (
        <>
          <Title
            actions={
              <>
                {onGlobal && (
                  <IconButton label="全库文献" onClick={onGlobal}>
                    <LibraryBig />
                  </IconButton>
                )}
                {items.length > 1 && (
                  <IconButton label="文献查重" onClick={() => setDialog({ type: 'duplicates' })}>
                    <Files />
                  </IconButton>
                )}
                <button
                  className="btn"
                  title={unread ? '领域动态 · ' + unread + ' 条未读' : undefined}
                  onClick={() => setDialog({ type: 'discover' })}
                >
                  <SearchCheck />
                  发现文献
                  {unread > 0 && (
                    <span className="good" aria-hidden>
                      {unread}
                    </span>
                  )}
                </button>
                <IconButton label="导入文件夹" onClick={() => setDialog({ type: 'folder' })}>
                  <FolderInput />
                </IconButton>
                <button className="btn primary" onClick={onImport}>
                  <Plus />
                  导入 PDF
                </button>
              </>
            }
          >
            文献库
          </Title>
          <LibraryControls
            project={project}
            edit={edit}
            notify={notify}
            matches={matches}
            index={index}
            compare={compare}
            canCompare={!!(available.length || selected.size)}
            selected={selected}
          />
          {!matches.length && <div className="empty">{items.length ? '未找到文献' : '将 PDF 拖入此处'}</div>}
          <Pager name="文献库" {...pager} />
          {visible.map((entry) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              notes={excerpts.get(entry.id)}
              topics={index.byEntry.get(entry.id)}
              versions={versions.get(entry.id)}
              review={(to) =>
                setDialog({ type: 'review', pair: { projectId: project.id, from: entry.id, to } })
              }
              selected={selected.has(entry.id)}
              controls={props}
              toggle={() => toggle(entry.id)}
              edit={() => setDialog({ type: 'metadata', item: entry })}
              screen={() => setDialog({ type: 'screen', item: entry })}
              pair={pair}
            />
          ))}
        </>
      )}
      <Suspense fallback={null}>
        {dialog?.type === 'review' && <VersionReviewDialog {...props} pair={dialog.pair} close={close} />}
        {dialog?.type === 'folder' && (
          <FolderDialog key={project.id} project={project} edit={edit} go={go} close={close} />
        )}
        {dialog?.type === 'duplicates' && <Duplicates {...props} items={items} close={close} />}
        {dialog?.type === 'discover' && (
          <Discovery
            {...props}
            key={dialog.request?.id ?? project.id}
            initial={dialog.request?.query}
            resume={dialog.request?.resume}
            target={dialog.request?.target}
            onOpenResult={dialog.request?.onOpenResult}
            onClose={close}
          />
        )}
        {dialog?.type === 'pair' && (
          <PairDialog {...props} projectId={project.id} entry={dialog.item} onClose={close} />
        )}
        {dialog?.type === 'screen' && <ScreeningDialog {...props} entry={dialog.item} onClose={close} />}
      </Suspense>
      {dialog?.type === 'metadata' && (
        <MetadataDialog
          paper={dialog.item}
          removal={props}
          onClose={close}
          save={(metadata) => {
            edit((p) => {
              const record = entries(p).find((f) => f.id === dialog.item.id)
              if (record) Object.assign(record, metadata)
            })
            close()
            notify('已更新文献信息')
          }}
        />
      )}
    </div>
  )
}
