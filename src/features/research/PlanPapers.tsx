import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { Paper } from '../../shared/model'
import { Pager } from '../library/Pager'
import { pageOf } from '../library/pagination'

export function PlanPapers({ papers, open }: { papers: Paper[]; open: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [anchor, jump] = useState<string>()
  const terms = query.trim().normalize('NFKC').toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const matches = terms.length
    ? papers.filter((p) => {
        const item = [p.title, p.authors, p.doi, p.year, p.tags, p.fileName]
          .join(' ')
          .normalize('NFKC')
          .toLocaleLowerCase()
        return terms.every((term) => item.includes(term))
      })
    : papers
  const { page, visible } = pageOf(matches, anchor, (p) => p.id)
  return (
    <>
      <input
        type="search"
        className="field"
        aria-label="筛选项目全文"
        placeholder="题名、作者、标签或 DOI"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          jump(undefined)
        }}
      />
      <Pager name="项目全文" page={page} count={matches.length} jump={(index) => jump(matches[index]?.id)} />
      <div className="results scroller" key={page}>
        {visible.map((p) => (
          <button key={p.id} className="list-row" title={p.title} onClick={() => open(p.id)}>
            <span className="fill cut">{p.title}</span>
            {p.year && <span className="muted">{p.year}</span>}
            <ArrowUpRight aria-hidden size={15} />
          </button>
        ))}
        {!matches.length && <div className="empty">没有匹配的全文</div>}
      </div>
    </>
  )
}
