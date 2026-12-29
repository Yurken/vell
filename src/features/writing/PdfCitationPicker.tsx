import { useMemo, useState } from 'react'
import type { Block, Project, Source } from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { sourceOptions } from './sourceOptions'

type Props = { project: Project; baseline: Block; selection: Source[]; set: (v: Source[]) => void }
export function PdfCitationPicker({ project, baseline, selection, set }: Props) {
  const [query, filter] = useState('')
  const [limit, more] = useState(30)
  const sources = useMemo(() => sourceOptions(project), [project])
  const original = baseline.source && anchorKey(baseline.source)
  const chosen = new Set(selection.map(anchorKey))
  const terms = query.trim().toLocaleLowerCase().split(/\s+/)
  const rows = sources.filter(
    (x) => x.key !== original && !chosen.has(x.key) && terms.every((t) => x.query.includes(t)),
  )

  return (
    <>
      {' '}
      <input
        data-focus
        className="field"
        type="search"
        aria-label="查找引用"
        placeholder="文献、作者、笔记或原句"
        value={query}
        onChange={(e) => {
          filter(e.target.value)
          more(30)
        }}
      />
      <div className="scroller results citation-results">
        {rows.slice(0, limit).map((x) => (
          <button
            type="button"
            className="list-row"
            key={x.key}
            onClick={() => set([...selection, x.source])}
          >
            <div className="fill cut">
              {x.title}
              {x.clip && (
                <div title={x.clip} className="muted cut">
                  {x.clip}
                </div>
              )}
            </div>
            <span className="muted">{x.kind}</span>
          </button>
        ))}
        {rows.length > limit && (
          <button className="ghost" onClick={() => more(limit + 30)}>
            显示更多
          </button>
        )}
        {!rows.length && (
          <span className="muted">{project.papers.length ? '没有其他匹配的出处' : '项目中还没有 PDF'}</span>
        )}
      </div>
    </>
  )
}
