import { WebCitation } from '../web/WebCitation'
import { EvidenceMap } from './EvidenceMap'
import { Timeline } from './ActivityTimeline'
import { timeline, momentPapers, filterTimeline } from './timeline'
import { Cite, Title } from '../../shared/ui'
import type { Project, EditProject, Source, Prepare } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { links } from './shared'

export function Evidence({
  project: p,
  edit,
  openSource,
  pick,
  prepare,
}: {
  prepare: Prepare
  project: Project
  edit: EditProject
  openSource: (s: Source) => void
  pick: (h: Hit) => void
}) {
  const term = p.evidenceQuery ?? ''
  const time = !!p.evidenceTimeline
  const moments = time ? timeline(p) : []
  const all = time ? [] : links(p)
  const id = p.evidenceFilter
  const shown = all.filter(
    (x) =>
      (!id || x.source?.paperId === id) &&
      [x.detail, x.label, x.source?.quote, x.web?.title, x.web?.url, x.web?.quote]
        .join(' ')
        .toLocaleLowerCase()
        .includes(term.trim().toLocaleLowerCase()),
  )
  const select = (paperId?: string) =>
    edit((x) => {
      x.evidenceFilter = paperId
    })
  const totals = new Map<string, number>()
  for (const moment of moments)
    for (const id of momentPapers(moment)) totals.set(id, (totals.get(id) ?? 0) + 1)
  for (const row of all)
    if (row.source) totals.set(row.source.paperId, (totals.get(row.source.paperId) ?? 0) + 1)
  return (
    <div className="page">
      <Title
        actions={
          <div className="segments">
            {['列表', '关系图', '时间线'].map((label, index) => (
              <button
                key={index}
                aria-pressed={(time ? 2 : p.evidenceMap ? 1 : 0) === index}
                onClick={() =>
                  edit((x) => {
                    x.evidenceMap = index === 1
                    x.evidenceTimeline = index === 2
                  })
                }
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        证据关系
      </Title>
      <input
        className="field"
        type="search"
        aria-label="筛选证据"
        placeholder="原句、结论或引用位置"
        value={term}
        onChange={(e) =>
          edit((x) => {
            x.evidenceQuery = e.target.value
          })
        }
      />
      <div className="relations">
        <div className="relation-list">
          <button className="list-row" aria-current={!id} onClick={() => select()}>
            {time ? '全部活动' : '全部来源'}{' '}
            <span className="count">{time ? moments.length : all.length}</span>
          </button>
          {p.papers.map((f) => (
            <button
              className="list-row"
              key={f.id}
              title={f.title}
              aria-current={id === f.id}
              onClick={() => select(f.id)}
            >
              <span className="cut">{f.title}</span>
              <span className="count">{totals.get(f.id) ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="relation-body">
          {time ? (
            <Timeline
              project={p}
              edit={edit}
              rows={filterTimeline(moments, term, id)}
              pick={pick}
              openSource={openSource}
            />
          ) : p.evidenceMap ? (
            <EvidenceMap rows={shown} project={p} prepare={prepare} pick={pick} openSource={openSource} />
          ) : (
            shown.map((link, i) => (
              <div className="rel-item" key={i}>
                <span className="muted">
                  {link.label}
                  {link.frozen ? ' · 已冻结' : ''}
                </span>
                <button className="link" onClick={() => pick(link.hit)}>
                  {link.detail || '查看记录'}
                </button>
                {link.web && <WebCitation source={link.web} />}
                {link.source?.quote && <p className="quote">{link.source.quote}</p>}
                {link.source && <Cite project={p} source={link.source} onOpen={openSource} />}
              </div>
            ))
          )}
          {!time && !shown.length && <div className="empty">没有匹配的引用</div>}
        </div>
      </div>
    </div>
  )
}
