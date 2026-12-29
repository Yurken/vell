import { AnnotationNotice } from '../annotations/AnnotationNotice'
import type { useCitations } from './useCitations'
import { Fragment, useLayoutEffect, useRef } from 'react'
import {
  blockSources,
  currentDraft,
  paperTab,
  type Block,
  type EditProject,
  type Project,
  type Source,
} from '../../shared/model'
import { RestoreQuote } from './RestoreQuote'
import { VersionRun } from './VersionSources'
import { WebCitation } from '../web/WebCitation'
import { Cite } from '../../shared/ui'
import { RunLink, RunLinks } from '../experiments/RunLinks'
import { MetricSource } from '../experiments/MetricSource'
import type { Hit } from '../workspace/shared'
import { noteTitle } from '../notes/markdown'

type Props = {
  citations: ReturnType<typeof useCitations>
  quotes?: boolean
  edit: EditProject
  b: Block
  project: Project
  openSource: (s: Source) => void
  openRun: (id: string) => void
  pick: (h: Hit) => void
}
export function BlockSources({ citations, quotes, b, edit, project, openSource, openRun, pick }: Props) {
  const draft = currentDraft(project)
  const frozen = draft?.frozenPapers
  const savedRuns = draft?.frozenRuns
  function experiment(id: string) {
    const saved = savedRuns?.find((r) => r.id === id)
    return saved ? (
      <VersionRun
        key={id}
        project={project}
        saved={saved}
        current={project.runs.find((r) => r.id === id)}
        papers={frozen}
        openRun={openRun}
        openSource={openSource}
      />
    ) : (
      <RunLink key={id} project={project} runId={id} openRun={openRun} />
    )
  }
  const repaired = useRef<number | undefined>(undefined)
  const linkAfterRepair = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    if (repaired.current === undefined) return
    linkAfterRepair.current?.focus({ preventScroll: true })
    linkAfterRepair.current = null
    repaired.current = undefined
  }, [b])
  function citation(source: Source, index: number) {
    const link = (
      <Cite
        project={project}
        buttonRef={(node) => {
          if (node && repaired.current === index) linkAfterRepair.current = node
        }}
        reference={citations.frozen.get(source.paperId)}
        order={citations.duplicates.get(source.paperId)}
        source={source}
        onOpen={openSource}
      />
    )
    if (source.quote?.trim() || source.rect || source.textRegion || !citations.files.has(source.paperId))
      return link
    return (
      <div className="row cite-line">
        {link}
        <RestoreQuote
          project={project}
          draft={draft}
          blockId={b.id}
          block={b}
          source={source}
          onSaved={() => {
            repaired.current = index
          }}
        />
      </div>
    )
  }
  const note = b.noteId && project.notes.find((n) => n.id === b.noteId)
  const cell = b.matrixCell
  const label = cell && { method: '方法', dataset: '数据集', result: '结果' }[cell.field]
  const linked = cell && project.papers.some((p) => p.id === cell.paperId)
  return (
    <>
      {cell &&
        (linked ? (
          <button
            className="ghost cut block-note"
            onClick={() =>
              pick({
                tab: 'matrix',
                category: '文献对比',
                title: label || '',
                comparisonId: cell.paperId,
                matrixCell: cell,
                source: b.source,
              })
            }
          >
            对比表 · {label}
          </button>
        ) : (
          <span className="muted">原对比项已移除</span>
        ))}
      {b.annotation && <AnnotationNotice record={b} project={project} edit={edit} />}
      {b.web && <WebCitation source={b.web} />}
      {b.referenceIds?.map((id) => {
        if (blockSources(b).some((s) => s.paperId === id)) return null
        const ref = citations.frozen.get(id) ?? citations.files.get(id)
        const title = ref?.title || '题名待补'
        const label = (ref?.bibKey || '书目') + ' · ' + title
        if (!citations.files.has(id) || project.removedPapers?.some((item) => item.paper.id === id))
          return (
            <span className="muted" key={id}>
              {label} · 原文不在库中
            </span>
          )
        return (
          <button
            className="ghost cut block-note"
            key={id}
            title={label}
            onClick={() => pick({ tab: paperTab(id), title, category: '参考文献' })}
          >
            {label}
          </button>
        )
      })}
      {blockSources(b).map((source, i) => (
        <Fragment key={i}>
          {quotes && source.quote && <blockquote className="quote">{source.quote}</blockquote>}
          {citation(source, i)}
        </Fragment>
      ))}
      {b.metricSummary ? (
        <MetricSource
          project={project}
          report={b.metricSummary}
          text={b.text}
          openRun={openRun}
          openSource={openSource}
        />
      ) : (
        !!b.runIds?.length &&
        (savedRuns?.some((r) => b.runIds!.includes(r.id)) ? (
          <details className="v-run">
            <summary>关联实验 · {b.runIds.length} 条</summary>
            {b.runIds.map(experiment)}
          </details>
        ) : (
          <RunLinks project={project} runIds={b.runIds} openRun={openRun} />
        ))
      )}
      {b.runId && experiment(b.runId)}
      {note ? (
        <button
          className="ghost cut block-note"
          title={noteTitle(note)}
          onClick={() => pick({ tab: 'notes', category: '笔记', title: noteTitle(note), noteId: note.id })}
        >
          笔记 · {noteTitle(note)}
          {b.noteAt !== undefined && note.modified > b.noteAt && note.text.trim() !== b.text.trim()
            ? ' · 已更新'
            : ''}
        </button>
      ) : (
        b.noteId && <span className="muted">关联笔记已删除</span>
      )}
    </>
  )
}
