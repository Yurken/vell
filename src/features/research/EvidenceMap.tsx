import { WebCitation } from '../web/WebCitation'
import { anchorKey } from '../reader/annotations'
import { exactQuote } from '../writing/reviewFindings'
import { Cite } from '../../shared/ui'
import type { Project, Prepare, Reference, Source } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import type { Link } from './shared'

type Props = {
  project: Project
  rows: Link[]
  openSource: (source: Source) => void
  pick: (hit: Hit) => void
  prepare: Prepare
}
export function EvidenceMap({ project: p, rows, openSource, pick, prepare }: Props) {
  const grouped = new Map<string, Link[]>()
  for (const row of rows) {
    const key = row.web ? 'web:' + row.web.id : row.source ? anchorKey(row.source) : 'record:' + grouped.size
    const group = grouped.get(key) ?? []
    group.push(row)
    grouped.set(key, group)
  }
  const titles = new Map(p.papers.map((f) => [f.id, f.title]))
  const removed = new Map(p.removedPapers?.map(({ paper }) => [paper.id, paper.title]))
  return (
    <div className="evidence-map">
      {Array.from(grouped, ([key, group]) => {
        const source = group[0].source
        const current = source && (titles.get(source.paperId) || removed.get(source.paperId))
        const name = (row: Link) => row.reference?.title || current || '缺少文献'
        const editions = new Map<string, Reference | undefined>()
        for (const row of group) {
          const title = name(row)
          if (!editions.has(title) || !editions.get(title)) editions.set(title, row.reference)
        }
        return (
          <div className="ev-group" key={key}>
            <div className="ev-root">
              {group[0].web ? (
                <WebCitation source={group[0].web} />
              ) : source ? (
                Array.from(editions, ([title, reference]) => (
                  <Cite
                    key={title}
                    project={p}
                    title={reference?.title}
                    reference={reference}
                    source={source}
                    onOpen={openSource}
                  />
                ))
              ) : (
                <span className="muted">未关联原文</span>
              )}
              {source && (
                <p className="ev-excerpt">
                  {source.quote || (source.textRegion ? '文字标注' : source.rect ? '原文框选' : '页码引用')}
                </p>
              )}
              {source && titles.has(source.paperId) && exactQuote(source) && (
                <button
                  className="ghost"
                  onClick={() =>
                    prepare({
                      prompt:
                        '根据所选原文逐项核对引用，指出证据不足或表述超出原文的地方。分别列出支持与反例。',
                      materials: [
                        {
                          label: name(group[0]) + ' · 第 ' + source.page + ' 页',
                          text: source.quote,
                          source,
                        },
                        ...group.map((row) => ({ label: row.label, text: row.detail })),
                      ],
                    })
                  }
                >
                  核对引用
                </button>
              )}
            </div>
            <ul>
              {group.map((row, index) => (
                <li key={index}>
                  <button onClick={() => pick(row.hit)}>
                    <span className={'cut ' + (row.label.includes('反例') ? 'red' : 'muted')}>
                      {row.label}
                      {row.frozen ? ' · 已冻结' : ''}
                    </span>
                    {editions.size > 1 && <span className="muted ev-excerpt">{name(row)}</span>}
                    <span className="ev-excerpt">{row.detail || '查看记录'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}
