import { ToolbarIcon } from '../../shared/ToolbarButton'
import { lazy, Suspense, useState, useMemo } from 'react'
import { ChevronsLeft, Download, FileSearch, FilePenLine } from 'lucide-react'
import { Pager } from './Pager'
import { useLibraryPage } from './useLibraryPage'
import { MatrixRows } from './MatrixRows'
import { download } from '../../shared/files'
import { Title } from '../../shared/ui'
import { ComparisonDialog } from './ComparisonDialog'
import { useComparison } from './useComparison'
import { type Entry, hasPdf } from './records'
import { columns, keys, exportMatrix, type Extract, type LibraryProps } from './shared'
import { findings, reviewProgress } from './survey'
import { returnSurvey } from './surveySession'
import type { Candidate } from './types'

const MatrixCapture = lazy(() => import('./MatrixCapture'))
const SurveyDialog = lazy(() => import('./SurveyDialog').then((m) => ({ default: m.SurveyDialog })))
export function Matrix({
  items,
  excerpts,
  controls,
  onPair,
}: {
  items: Entry[]
  excerpts: Map<string, Extract[]>
  controls: LibraryProps
  onPair: (entry: Candidate) => void
}) {
  const { go, project } = controls
  const { visible, host, onScroll, pager } = useLibraryPage(items, 'matrix', controls)
  const { papers: all, candidates, comparisonIds } = project
  const { session, paper: active, start: setCell, close, open, save } = useComparison(controls)
  const [extract, openExtract] = useState(false)
  const [preview, setPreview] = useState(() => !controls.focusCell && !!returnSurvey(project))
  const papers = useMemo(() => items.filter(hasPdf), [items])
  const rows = useMemo(
    () => findings({ papers: all, candidates, comparisonIds }),
    [all, candidates, comparisonIds],
  )
  const progress = useMemo(() => reviewProgress(items), [items])
  const pending =
    session &&
    !session.base.checked &&
    session.base.text.trim() &&
    progress.pending.find((item) => item.paper.id !== session.paperId || item.field !== session.field)
  return (
    <>
      <Title
        actions={
          <>
            <ToolbarIcon label="选择文献" onClick={() => go('papers')}>
              <ChevronsLeft />
            </ToolbarIcon>
            {!!items.length && (
              <ToolbarIcon
                label="导出 Markdown"
                onClick={() => download(project.name + '-文献对比.md', exportMatrix(items), 'text/markdown')}
              >
                <Download />
              </ToolbarIcon>
            )}
            {!!papers.length && (
              <ToolbarIcon label="从原文提取" onClick={() => openExtract(true)}>
                <FileSearch />
              </ToolbarIcon>
            )}
            {!!papers.length && (
              <ToolbarIcon
                label={rows.length ? '综述预览 · ' + rows.length : '综述预览'}
                count={rows.length}
                disabled={!rows.length}
                onClick={() => setPreview(true)}
              >
                <FilePenLine />
              </ToolbarIcon>
            )}
          </>
        }
      >
        文献对比
      </Title>
      {!!items.length && (
        <div className="row wrap lib-matrix-progress">
          <span className="muted fill">
            {[
              '全文 ' + progress.full,
              '仅摘要 ' + progress.abstract,
              '仅书目 ' + progress.metadata,
              progress.full ? '已核对 ' + progress.verified + ' 项' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          {!!progress.pending.length && (
            <button className="ghost" onClick={() => setCell(progress.pending[0])}>
              继续核对 · {progress.pending.length}
            </button>
          )}
        </div>
      )}
      <Pager name="文献对比" {...pager} />
      {!items.length ? (
        <div className="empty">暂无可对比文献。</div>
      ) : (
        <div className="lib-overflow" ref={host} onScroll={onScroll}>
          <table className="lib-table">
            <thead>
              <tr>
                <th>文献</th>
                {keys.map((k) => (
                  <th key={k}>{columns[k]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <MatrixRows items={visible} {...{ controls, onPair, setCell }} />
            </tbody>
          </table>
        </div>
      )}
      {session && active && (
        <ComparisonDialog
          key={active.id + session.field}
          project={project}
          session={session}
          paper={active}
          excerpts={excerpts.get(active.id) ?? []}
          close={close}
          open={open}
          save={save}
          continueReview={pending ? () => setCell(pending) : undefined}
        />
      )}
      {extract && (
        <Suspense fallback={null}>
          <MatrixCapture
            {...{ papers, excerpts, controls }}
            close={() => openExtract(false)}
            missing={items.length - papers.length}
          />
        </Suspense>
      )}
      {preview && (
        <Suspense fallback={null}>
          <SurveyDialog controls={controls} rows={rows} onClose={() => setPreview(false)} />
        </Suspense>
      )}
    </>
  )
}
