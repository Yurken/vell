import { History, Pencil, Quote } from 'lucide-react'
import { paperTab } from '../../shared/model'
import { IconButton } from '../../shared/ui'
import { type Entry, accessLabel, hasPdf } from './records'
import { columns, keys, type EditCell, type LibraryProps } from './shared'
import { reviewed, updateReview } from './survey'
import type { Candidate } from './types'

type Props = {
  items: Entry[]
  controls: LibraryProps
  onPair: (item: Candidate) => void
  setCell: (cell: EditCell, history?: boolean) => void
}
export function MatrixRows({ items, controls, onPair, setCell }: Props) {
  const { go, edit, openSource, onInsert } = controls
  return (
    <>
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
              <div className="lib-meta">{[paper.authors, paper.year].filter(Boolean).join(' · ')}</div>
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
                      <button className="cite" title={source.quote} onClick={() => openSource(source)}>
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
                            edit((p) => updateReview(p, paper.id, field, { selected: e.target.checked }))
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
    </>
  )
}
