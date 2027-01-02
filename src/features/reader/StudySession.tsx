import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { ChevronRight } from 'lucide-react'
import type { Source, StudyTarget } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import type { ReaderProps } from './shared'
import { StudyDialog, StudyProgress } from './StudyDialog'
import { StudyComparison } from './StudyComparison'
import { endPage, paperStudies, rangeLabel, taskLabel } from './studyRecords'
import './study.css'

const Diagram = lazy(() => import('./guide/Diagram'))
type Panel =
  | { mode: 'diagram'; page: number; rect?: Source['rect'] }
  | { mode: 'prepare'; initial?: StudyTarget }
  | { mode: 'run'; id: string; target: StudyTarget }
  | { mode: 'shelf' }
  | { mode: 'view'; id: string; page?: number }
type Stored = Pick<ReaderProps, 'paperId' | 'page' | 'studies' | 'studyId' | 'studyPage' | 'consumedStudy'>

export function useStudySession(reader: ReaderProps, pdf: PDFDocumentProxy, page: number) {
  return useStudyPanels(reader, page, { pdf, reader })
}

export function StoredStudies(props: Stored) {
  const session = useStudyPanels(props, props.page)
  return (
    <>
      {session.open && (
        <button className="btn" onClick={session.open}>
          研读记录
        </button>
      )}
      {session.dialog}
    </>
  )
}

function useStudyPanels(
  { paperId, studies, studyId, studyPage, consumedStudy }: Stored,
  page: number,
  source?: { reader: ReaderProps; pdf: PDFDocumentProxy },
) {
  const { studyRunner: runner, deleteStudy } = source?.reader ?? {}
  const total = source?.pdf.numPages
  const [panel, set] = useState<Panel>()
  const shelf = useMemo(() => paperStudies(studies, paperId, total), [studies, paperId, total])
  const opened = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!studyId) {
      opened.current = undefined
      return
    }
    if (opened.current === studyId) return
    opened.current = studyId
    if (shelf.some((item) => item.id === studyId)) set({ mode: 'view', id: studyId, page: studyPage })
    else set({ mode: 'shelf' })
    consumedStudy?.()
  }, [studyId, studyPage, shelf, consumedStudy])
  const diagram = source?.reader.saveFigure
    ? (page: number, rect?: Source['rect']) => set({ mode: 'diagram', page, rect })
    : undefined
  const active = runner?.latest
  const start = () => {
    if (active?.busy && active.study?.paperId === paperId)
      set({ mode: 'run', id: active.id, target: active.study })
    else set({ mode: 'prepare' })
  }
  const run = (target: StudyTarget) => {
    if (runner && target.paperId === paperId) set({ mode: 'run', target, id: runner.start(target) })
  }
  const resume = (target: StudyTarget) => {
    if (runner && !runner.issue && !runner.blocked) {
      try {
        return run(target)
      } catch {
        // Let the task picker explain unavailable settings or a changed scope.
      }
    }
    set({ mode: 'prepare', initial: target })
  }
  const close = () => set(undefined)
  const browse = () => set({ mode: 'shelf' })
  function content() {
    if (!panel) return null
    if (panel.mode === 'prepare' && runner && source)
      return (
        <StudyDialog
          runner={runner}
          total={source.pdf.numPages}
          paperId={paperId}
          page={page}
          close={close}
          run={run}
          diagram={diagram}
          initial={panel.initial}
          records={shelf}
          view={(id) => set({ mode: 'view', id })}
          browse={browse}
        />
      )
    const record = (panel.mode === 'view' || panel.mode === 'run') && shelf.find((r) => r.id === panel.id)
    if (panel.mode === 'run' && !record && runner)
      return (
        <StudyProgress
          runner={runner}
          id={panel.id}
          close={close}
          retry={() => resume(panel.target)}
          adjust={() => set({ mode: 'prepare', initial: panel.target })}
        />
      )
    const remove =
      record && deleteStudy
        ? () => {
            deleteStudy(record.id)
            if (shelf.length > 1) browse()
            else close()
          }
        : undefined
    if (source && (panel.mode === 'diagram' || (record && record.figure))) {
      const saved = record || undefined
      return (
        <Suspense
          fallback={
            <TaskPanel title="架构图解" onClose={close}>
              <span role="status">正在加载…</span>
            </TaskPanel>
          }
        >
          <Diagram
            key={saved?.id ?? 'new'}
            reader={source.reader}
            pdf={source.pdf}
            page={panel.mode === 'diagram' ? panel.page : saved!.start}
            area={panel.mode === 'diagram' ? panel.rect : saved?.figure?.rect}
            record={saved}
            close={close}
            back={saved ? browse : start}
            remove={remove}
          />
        </Suspense>
      )
    }
    if (record && !source)
      return (
        <TaskPanel title="研读记录" onClose={close}>
          <div className="row wrap">
            <button className="ghost" onClick={browse}>
              全部记录
            </button>
            <span className="fill cut">
              {taskLabel(record)} · {rangeLabel(record)}
            </span>
            <span className="muted">原文不可用</span>
          </div>
          <article className="rd-study-body rd-study-readonly" tabIndex={0}>
            {record.text}
          </article>
        </TaskPanel>
      )
    if (record && source)
      return (
        <StudyComparison
          key={record.id}
          record={record}
          studyPage={panel.mode === 'view' ? panel.page : undefined}
          studyAction={source.reader.studyAction}
          studyUsage={source.reader.studyUsage}
          pdf={source.pdf}
          close={close}
          browse={browse}
          onMore={source.reader.onMore}
          onClip={source.reader.onClip}
          onInsert={source.reader.onInsert}
          diagram={diagram}
          remove={remove}
          resume={runner ? resume : undefined}
        />
      )
    return (
      <TaskPanel title="研读记录" onClose={close}>
        <div className="scroller rd-study-shelf">
          {!shelf.length && <p className="empty">本篇暂无研读记录</p>}
          {shelf.map((entry) => (
            <button
              className="list-row"
              key={entry.id}
              onClick={() => set({ mode: 'view', id: entry.id })}
              aria-current={page >= entry.start && page <= endPage(entry) ? 'page' : undefined}
            >
              <span className="fill cut" title={entry.text.slice(0, 200)}>
                {taskLabel(entry)} · {rangeLabel(entry)}
                {entry.figure && ' · ' + entry.text.split('\n', 1)[0]}
              </span>
              {entry.model && <span className="muted cut">{entry.model}</span>}
              <time className="muted">{new Date(entry.created).toLocaleDateString('zh-CN')}</time>
              <ChevronRight size={15} aria-hidden />
            </button>
          ))}
        </div>
        {runner && (
          <div className="actions">
            <button className="btn" onClick={start}>
              新建研读
            </button>
          </div>
        )}
      </TaskPanel>
    )
  }
  return {
    diagram: diagram && ((s: Source) => diagram(s.page, s.rect)),
    open: runner ? start : shelf.length ? browse : undefined,
    dialog: content(),
  }
}
