import { ToolbarIcon } from '../../shared/ToolbarButton'
import { ContextMenu, type MenuAnchor } from '../../shared/ContextMenu'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Columns2, FolderInput, Files, LibraryBig, FileUp, SearchCheck, X } from 'lucide-react'
import { Title } from '../../shared/ui'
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
import { libraryPaper } from './paperPreview'
import { initialPreviews, useLibraryPreviews } from './useLibraryPreviews'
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
  const [menu, setMenu] = useState<MenuAnchor>()
  const closeMenu = useCallback(() => setMenu(undefined), [])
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
  const [previews, setPreviews] = useState(initialPreviews)
  const originals = useMemo(() => new Map(items.map((entry) => [entry.id, entry])), [items])
  const displayed = useMemo(() => papers.map((p) => libraryPaper(p, previews.get(p.id))), [papers, previews])
  const matches = useMemo(
    () =>
      filterEntries(
        { papers: displayed, candidates, filter, libraryTopic, libraryFilter, librarySort },
        excerpts,
        index,
      ),
    [displayed, candidates, filter, libraryTopic, libraryFilter, librarySort, excerpts, index],
  )
  const available = useMemo(() => matches.filter((item) => statusOf(item) !== 'excluded'), [matches])
  const { visible, host, pager } = useLibraryPage(matches, 'papers', props)
  const reading = useLibraryPreviews(visible, papers, project.view === 'papers', setPreviews)
  function setSelection(ids: string[]) {
    edit((p) => {
      p.comparisonIds = ids
      firstPage(p, 'matrix')
      if (p.libraryPage) delete p.libraryPage.left
    })
  }
  function toggle(id: string) {
    const ids = new Set(selected)
    if (ids.has(id)) ids.delete(id)
    else ids.add(id)
    setSelection([...ids])
  }
  function clearSelection() {
    setSelection([])
  }
  function compare() {
    if (!selected.size) setSelection(available.map((item) => item.id))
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
                  <ToolbarIcon label="全库文献" onClick={onGlobal}>
                    <LibraryBig />
                  </ToolbarIcon>
                )}
                {items.length > 1 && (
                  <ToolbarIcon label="文献查重" onClick={() => setDialog({ type: 'duplicates' })}>
                    <Files />
                  </ToolbarIcon>
                )}
                <ToolbarIcon
                  label="发现文献"
                  title={unread ? '发现文献 · 领域动态 ' + unread + ' 条未读' : undefined}
                  aria-description={unread ? '领域动态 ' + unread + ' 条未读' : undefined}
                  count={unread}
                  onClick={() => setDialog({ type: 'discover' })}
                >
                  <SearchCheck />
                </ToolbarIcon>
                <ToolbarIcon label="导入文件夹" onClick={() => setDialog({ type: 'folder' })}>
                  <FolderInput />
                </ToolbarIcon>
                <ToolbarIcon label="导入 PDF" onClick={onImport}>
                  <FileUp />
                </ToolbarIcon>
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
            clearSelection={clearSelection}
            canCompare={!!(available.length || selected.size)}
            selected={selected}
            reading={reading}
          />
          {!matches.length && <div className="empty">{items.length ? '未找到文献' : '将 PDF 拖入此处'}</div>}
          {visible.map((entry) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              original={originals.get(entry.id)!}
              pages={previews.get(entry.id)?.pages}
              notes={excerpts.get(entry.id)}
              topics={index.byEntry.get(entry.id)}
              versions={versions.get(entry.id)}
              review={(to) =>
                setDialog({ type: 'review', pair: { projectId: project.id, from: entry.id, to } })
              }
              selected={selected.has(entry.id)}
              openMenu={selected.size > 1 && selected.has(entry.id) ? setMenu : undefined}
              controls={props}
              toggle={() => toggle(entry.id)}
              edit={() => setDialog({ type: 'metadata', item: originals.get(entry.id)! })}
              screen={() => setDialog({ type: 'screen', item: originals.get(entry.id)! })}
              pair={pair}
            />
          ))}
          <Pager name="文献库" {...pager} />
          {menu && selected.size > 1 && selected.has(menu.id) && (
            <ContextMenu
              anchor={menu}
              label="已选文献"
              close={closeMenu}
              items={[
                { label: '对比文献', detail: selected.size + ' 篇', icon: Columns2, onSelect: compare },
                { label: '清除选择', icon: X, onSelect: clearSelection },
              ]}
            />
          )}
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
