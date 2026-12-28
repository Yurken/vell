import { useMemo, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { Project } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import { readerReferences, referencePages } from './references'
import './links.css'

type Props = {
  project: Project
  paperId: string
  page: number
  count: number
  pick: (hit: Hit) => void
  close: () => void
}

function Results({
  rows,
  page,
  pick,
}: {
  rows: ReturnType<typeof readerReferences>
  page: number
  pick: (hit: Hit) => void
}) {
  const [limit, more] = useState(40)
  return (
    <div className="rd-reference-list">
      {referencePages(rows.slice(0, limit)).map(([number, links]) => (
        <section
          key={number}
          aria-label={'第 ' + number + ' 页'}
          aria-current={number === page ? 'page' : undefined}
        >
          <h4>第 {number} 页</h4>
          {links.map(({ key, hit }) => (
            <button className="list-row" key={key} onClick={() => pick(hit)} title={hit.title}>
              <span className="muted">{hit.category}</span>
              <span className="fill">{hit.title}</span>
              <ArrowUpRight size={15} aria-hidden />
            </button>
          ))}
        </section>
      ))}
      {rows.length > limit && (
        <button className="ghost" onClick={() => more(limit + 40)}>
          显示更多
        </button>
      )}
    </div>
  )
}

export function ReaderLinks({ project, paperId, page, count, pick, close }: Props) {
  const all = useMemo(() => readerReferences(project, paperId, count), [project, paperId, count])
  const here = all.filter((row) => row.page === page)
  const [whole, setWhole] = useState(!here.length && !!all.length)
  const rows = whole ? all : here
  return (
    <Dialog title="引用位置" onClose={close}>
      <div className="segments rd-reference-scope" role="group" aria-label="引用范围">
        <button aria-pressed={!whole} onClick={() => setWhole(false)}>
          当前页 · {here.length}
        </button>
        <button aria-pressed={whole} onClick={() => setWhole(true)}>
          整篇 · {all.length}
        </button>
      </div>
      {rows.length ? (
        <Results
          key={String(whole)}
          rows={rows}
          page={page}
          pick={(hit) => {
            close()
            pick(hit)
          }}
        />
      ) : (
        <div className="empty">{all.length ? '本页暂无引用' : '本篇暂无引用'}</div>
      )}
    </Dialog>
  )
}
