import { useState } from 'react'
import { ChevronsLeft, Download, FilePenLine, Pencil, Quote } from 'lucide-react'
import { paperTab } from '../../shared/model'
import { download } from '../../shared/files'
import { IconButton, Title } from '../../shared/ui'
import { ComparisonDialog } from './LibraryDialogs'
import { type Entry, accessLabel, hasPdf } from './records'
import {
  columns,
  keys,
  exportMatrix,
  updateCell,
  type EditCell,
  type Extract,
  type LibraryProps,
} from './shared'
import { findings, reviewed, reviewProgress, updateReview } from './survey'
import { SurveyDialog } from './SurveyDialog'
import type { Candidate } from './types'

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
  const { go, edit, notify, openSource, onInsert, project } = controls
  const [cell, setCell] = useState<EditCell>()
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
      {cell && (
        <ComparisonDialog
          cell={cell}
          excerpts={excerpts.get(cell.paper.id) ?? []}
          onClose={() => setCell(undefined)}
          save={(text, source, checked) => {
            edit((p) => {
              const paper = p.papers.find((item) => item.id === cell.paper.id)
              if (paper) updateCell(paper, cell.field, text, source, checked)
            })
            setCell(undefined)
            notify('已更新' + columns[cell.field])
          }}
        />
      )}
      {preview && <SurveyDialog controls={controls} rows={rows} onClose={() => setPreview(false)} />}
    </>
  )
}
