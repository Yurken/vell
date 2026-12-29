import { Fragment } from 'react'
import { Cite } from '../../shared/ui'
import type { Project, Source, Block } from '../../shared/model'
import { WebCitation } from '../web/WebCitation'
import { otherSelections, type passageSources } from './citations'

type Props = {
  project: Project
  block: Block
  sources: ReturnType<typeof passageSources>
  openSource: (source: Source) => void
}

export function PassageSources({ project, block, sources: { web, pages, books }, openSource }: Props) {
  if (!web && !pages.length && !books.length) return null
  return (
    <div className="row wrap">
      {web && <WebCitation source={web} />}
      {books.map(({ id, paper }) => (
        <span key={id} className="muted">
          {paper?.bibKey || '书目'} · {paper?.title || '未保存当时书目'}
        </span>
      ))}
      {pages.map(({ source, paper }) => {
        const title = paper?.title || '原文'
        const key = source.paperId + ':' + source.page
        const available =
          project.papers.some((p) => p.id === source.paperId) ||
          project.removedPapers?.some((item) => item.paper.id === source.paperId)
        return (
          <Fragment key={key}>
            <Cite project={project} reference={paper} title={title} source={source} onOpen={openSource} />
            {available &&
              otherSelections(block, source).map((item, i) => (
                <button
                  key={i}
                  className="link"
                  aria-label={title + ' · 第 ' + source.page + ' 页 · 第 ' + (i + 2) + ' 处'}
                  onClick={() => openSource(item)}
                >
                  第 {i + 2} 处
                </button>
              ))}
          </Fragment>
        )
      })}
    </div>
  )
}
