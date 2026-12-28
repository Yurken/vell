import { lazy, Suspense, useState } from 'react'
import { ChevronsLeft, Download, FilePenLine, History, Pencil, Quote } from 'lucide-react'
import { paperTab } from '../../shared/model'
import { download } from '../../shared/files'
import { IconButton, Title } from '../../shared/ui'
import { ComparisonDialog } from './ComparisonDialog'
import { useComparison } from './useComparison'
import { type Entry, accessLabel, hasPdf } from './records'
import { columns, keys, exportMatrix, type Extract, type LibraryProps } from './shared'
import { findings, reviewed, reviewProgress, updateReview } from './survey'
import { SurveyDialog } from './SurveyDialog'
import type { Candidate } from './types'

const MatrixCapture = lazy(() => import('./MatrixCapture'))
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
  const { go, edit, openSource, onInsert, project } = controls
  const { session, paper: active, start: setCell, close, open, save } = useComparison(controls)
  const [extract, openExtract] = useState(false)
  const [preview, setPreview] = useState(false)
  const papers = items.filter(hasPdf)
  const rows = findings(project)
  const progress = reviewProgress(items)
  return (
    <>
      <Title
        actions={
          <>
            <button className="btn" onClick={() => go('papers')}>
              <ChevronsLeft />
              选择文献
            </button>
            {!!items.length && (
              <IconButton
                label="导出 Markdown"
                onClick={() => download(project.name + '-文献对比.md', exportMatrix(items), 'text/markdown')}
              >
                <Download />
              </IconButton>
            )}
            {!!papers.length && (
              <button className="btn" onClick={() => openExtract(true)}>
                从原文提取
              </button>
            )}
            {!!papers.length && (
              <button className="btn primary" disabled={!rows.length} onClick={() => setPreview(true)}>
                <FilePenLine />
                综述预览{rows.length ? ' · ' + rows.length : ''}
              </button>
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
      {!items.length ? (
        <div className="empty">暂无可对比文献。</div>
      ) : (
        <div className="lib-overflow">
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
              {items.map((paper) => (
                <tr key={paper.id}>
                  <th scope="row">
                    {hasPdf(paper) ? (
                      <button className="lib-open" onClick={() => go(paperTab(paper.id))}>
                        {paper.title}
                      </button>
                    ) : (
                      <span className="lib-title">{paper.title}</span>
                    )}
                    {(paper.authors || paper.year) && (
                      <div className="lib-meta">
                        {[paper.authors, paper.year].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </th>
                  {!hasPdf(paper) ? (
                    <td colSpan={keys.length}>
                      <div className="row">
                        <span className="muted fill">{accessLabel(paper)} · 待核对</span>
                        <button className="btn" onClick={() => onPair(paper)}>
                          补充全文
                        </button>
                      </div>
                      {paper.abstract && (
                        <details className="lib-excerpts">
                          <summary>查看摘要</summary>
                          <p className="lib-abstract">{paper.abstract}</p>
                        </details>
                      )}
                    </td>
                  ) : (
                    keys.map((field) => {
                      const source = paper.evidence?.[field]
                      const approved = reviewed(paper, field)
                      return (
                        <td key={field}>
                          <button
                            className={'lib-cell' + (paper[field] ? '' : ' muted')}
                            aria-label={'编辑' + columns[field] + ' · ' + paper.title}
                            onClick={() => setCell({ paper, field })}
                          >
                            {paper[field] || '待填写'}
                            <Pencil aria-hidden />
                          </button>
                          {source && (
                            <div className="row lib-source">
                              <button
                                className="cite"
                                title={source.quote}
                                onClick={() => openSource(source)}
                              >
                                第 {source.page} 页
                              </button>
                              <IconButton label="引用原文到文稿" onClick={() => onInsert(source)}>
                                <Quote />
                              </IconButton>
                            </div>
                          )}
                          {source &&
                            (approved ? (
                              <label className="row lib-check">
                                <input
                                  type="checkbox"
                                  checked={!!paper.checks?.[field]?.selected}
                                  aria-label={'选入综述 · ' + paper.title + ' · ' + columns[field]}
                                  onChange={(e) =>
                                    edit((p) =>
                                      updateReview(p, paper.id, field, { selected: e.target.checked }),
                                    )
                                  }
                                />
                                选入综述
                              </label>
                            ) : (
                              <button className="link lib-check" onClick={() => setCell({ paper, field })}>
                                核对原文
                              </button>
                            ))}
                          {!!paper.checks?.[field]?.history?.length && (
                            <button
                              type="button"
                              className="ghost lib-cell-versions"
                              aria-label={'修改记录 · ' + paper.title + ' · ' + columns[field]}
                              onClick={() => setCell({ paper, field }, true)}
                            >
                              <History />
                              修改记录 · {paper.checks[field].history.length}
                            </button>
                          )}
                        </td>
                      )
                    })
                  )}
                </tr>
              ))}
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
      {preview && <SurveyDialog controls={controls} rows={rows} onClose={() => setPreview(false)} />}
    </>
  )
}
