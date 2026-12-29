import { duplicateRunNames } from '../experiments/runNames'
import { Fragment } from 'react'
import type { Draft, Project, Reference, Source, WebExcerpt } from '../../shared/model'
import { citationKeys } from '../library/keys'
import type { SelectedEvidence } from './answerEvidence'
import { references } from './shared'

export function WebEvidence({ web }: { web: WebExcerpt }) {
  return (
    <div className="quote">
      <div>
        网页 · {web.title} · {web.accessed}
      </div>
      {web.quote}
    </div>
  )
}

export function PdfEvidence({ source, title }: { source: Source; title?: string }) {
  return (
    <div className="quote">
      <div>{source.quote || (source.textRegion ? '文字标注' : source.rect ? '原文框选' : '页码引用')}</div>
      <span className="muted">
        {title ?? '缺少文献'} · 第 {source.page} 页
      </span>
    </div>
  )
}

type Props = {
  project: Project
  draft: Draft
  evidence: SelectedEvidence
  editPaper: (id: string) => void
}

export function InsertEvidence({ project, draft, evidence, editPaper }: Props) {
  const { web, sources, runs } = evidence
  const count = Number(!!web) + sources.length + runs.length
  if (!count) return null
  const refs = new Map<string, Reference>(references(project, draft).map((ref) => [ref.id, ref]))
  const prior = new Set(refs.keys())
  if (web) refs.set(web.id, web)
  const frozen = new Map(draft.frozenPapers?.map((ref) => [ref.id, ref]))
  const papers = new Map(project.papers.map((paper) => [paper.id, paper]))
  for (const { paperId } of sources) {
    const entry = frozen.get(paperId) ?? papers.get(paperId)
    if (entry) refs.set(paperId, entry)
  }
  // Keys can collide across the chosen PDFs and web page. Resolve the full set together.
  const keys = citationKeys([...refs.values()])
  const names = duplicateRunNames(project.runs)
  const shown = new Set<string>()
  return (
    <div className={count > 1 ? 'scroller results stack' : 'stack'}>
      {web && <WebEvidence web={web} />}
      {sources.map((source, i) => {
        const entry = refs.get(source.paperId)
        const key = keys.get(source.paperId)
        const first = !shown.has(source.paperId)
        shown.add(source.paperId)
        return (
          <Fragment key={i}>
            <PdfEvidence source={source} title={entry?.title} />
            {entry && first && (papers.has(source.paperId) || frozen.has(source.paperId)) && (
              <div className="row wrap">
                <span className="muted">
                  {prior.has(entry.id) ? '沿用引用' : '新增引用'} · <code>{key}</code>
                  {entry.bibKey && entry.bibKey !== key ? '（已调整重复或无效的键）' : ''}
                </span>
                {frozen.has(entry.id) ? (
                  <span className="muted">沿用该版本书目</span>
                ) : (
                  <button className="ghost" onClick={() => editPaper(entry.id)}>
                    {entry.authors && entry.year ? '编辑书目' : '补全书目'}
                  </button>
                )}
              </div>
            )}
          </Fragment>
        )
      })}
      {runs.map((run) => (
        <div key={run.id} className="quote">
          <div>实验 · {names.get(run.id) ?? run.name}</div>
          {run.result}
        </div>
      ))}
    </div>
  )
}
