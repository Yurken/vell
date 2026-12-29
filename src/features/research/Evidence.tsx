import { ToolbarIcon } from '../../shared/ToolbarButton'
import { List, Network, History } from 'lucide-react'
import { WebCitation } from '../web/WebCitation'
import { lazy, Suspense } from 'react'
import { Timeline } from './ActivityTimeline'
import { timeline, filterTimeline } from './timeline'
import { evidenceIndex, filterLinks } from './evidenceReferences'
import { Cite, Title } from '../../shared/ui'
import type { Project, EditProject, Source, Prepare } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { links } from './shared'

const EvidenceMap = lazy(() => import('./EvidenceMap').then((m) => ({ default: m.EvidenceMap })))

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
  const { rows, files } = evidenceIndex(p, all, moments)
  const shown = filterLinks(all, files, term, id)
  const select = (paperId?: string) =>
    edit((x) => {
      x.evidenceFilter = paperId
    })
  return (
    <div className="page">
      <Title
        actions={
          <div className="segments">
            {(
              [
                ['列表', List],
                ['关系图', Network],
                ['时间线', History],
              ] as const
            ).map(([label, Icon], index) => (
              <ToolbarIcon
                key={label}
                label={label}
                aria-pressed={(time ? 2 : p.evidenceMap ? 1 : 0) === index}
                onClick={() =>
                  edit((x) => {
                    x.evidenceMap = index === 1
                    x.evidenceTimeline = index === 2
                  })
                }
              >
                <Icon />
              </ToolbarIcon>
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
        placeholder="题名、原句、结论或引用位置"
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
          {rows.map((f) => (
            <button
              className="list-row"
              key={f.id}
              title={f.title}
              aria-current={id === f.id}
              onClick={() => select(f.id)}
            >
              <span className="fill cut">{f.title}</span>
              {f.status && <span className="muted">{f.status}</span>}
              <span className="count">{f.count}</span>
            </button>
          ))}
        </div>
        <div className="relation-body">
          {time ? (
            <Timeline
              project={p}
              edit={edit}
              rows={filterTimeline(moments, term, id, files)}
              pick={pick}
              openSource={openSource}
            />
          ) : p.evidenceMap ? (
            <Suspense
              fallback={
                <span className="muted" role="status">
                  正在打开关系图…
                </span>
              }
            >
              <EvidenceMap rows={shown} project={p} prepare={prepare} pick={pick} openSource={openSource} />
            </Suspense>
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
                {link.source && (
                  <Cite
                    project={p}
                    source={link.source}
                    title={link.reference?.title}
                    reference={link.reference}
                    onOpen={openSource}
                  />
                )}
              </div>
            ))
          )}
          {!time && !shown.length && <div className="empty">没有匹配的引用</div>}
        </div>
      </div>
    </div>
  )
}
