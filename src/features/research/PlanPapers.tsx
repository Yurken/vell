import { useMemo, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Pager } from '../library/Pager'
import { pageOf } from '../library/pagination'
import { hasPdf, type Entry } from '../library/records'
import { entryLabel } from '../library/planPair'

export function PlanPapers({
  papers,
  open,
  details,
}: {
  papers: Entry[]
  details?: boolean
  open: (entry: Entry) => void
}) {
  const [query, setQuery] = useState('')
  const [anchor, jump] = useState<string>()
  const names = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of papers) counts.set(p.title, (counts.get(p.title) ?? 0) + 1)
    return counts
  }, [papers])
  const terms = query.trim().normalize('NFKC').toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const matches = terms.length
    ? papers.filter((p) => {
        const item = [p.title, p.authors, p.doi, p.year, p.tags, hasPdf(p) ? p.fileName : undefined]
          .join(' ')
          .normalize('NFKC')
          .toLocaleLowerCase()
        return terms.every((term) => item.includes(term))
      })
    : papers
  const { page, visible } = pageOf(matches, anchor, (p) => p.id)
  const label = papers.some((p) => !hasPdf(p)) ? '项目文献' : '项目全文'
  return (
    <>
      <input
        type="search"
        className="field"
        aria-label={'筛选' + label}
        placeholder="题名、作者、标签或 DOI"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          jump(undefined)
        }}
      />
      <Pager name={label} page={page} count={matches.length} jump={(index) => jump(matches[index]?.id)} />
      <div className="results scroller" key={page}>
        {visible.map((p) => (
          <button key={p.id} className="list-row" title={p.title} onClick={() => open(p)}>
            <span className="fill cut">{p.title}</span>
            {details || (names.get(p.title) ?? 0) > 1 ? (
              <span className="muted cut" title={entryLabel(p)}>
                {entryLabel(p)}
                {(names.get(p.title) ?? 0) > 1 ? ' · ' + p.id.slice(0, 8) : ''}
              </span>
            ) : (
              p.year && <span className="muted">{p.year}</span>
            )}
            {hasPdf(p) ? <ArrowUpRight aria-hidden size={15} /> : <span className="link">补充全文</span>}
          </button>
        ))}
        {!matches.length && <div className="empty">没有匹配的文献</div>}
      </div>
    </>
  )
}
