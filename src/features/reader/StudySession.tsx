import { useEffect, useMemo, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { ChevronRight } from 'lucide-react'
import type { StudyTarget } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import type { ReaderProps } from './shared'
import { StudyDialog } from './StudyDialog'
import { StudyComparison } from './StudyComparison'
import { endPage, paperStudies, rangeLabel, taskLabel } from './studyRecords'
import './study.css'

type Panel =
  | { mode: 'prepare'; initial?: StudyTarget }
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
  const { prepare, deleteStudy } = source?.reader ?? {}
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
  const start = () => set({ mode: 'prepare' })
  const close = () => set(undefined)
  const browse = () => set({ mode: 'shelf' })
  function content() {
    if (!panel) return null
    if (panel.mode === 'prepare' && prepare && source)
      return (
        <StudyDialog
          pdf={source.pdf}
          paperId={paperId}
          title={source.reader.title ?? ''}
          page={page}
          close={close}
          prepare={prepare}
          initial={panel.initial}
          records={shelf.length}
          browse={browse}
        />
      )
    const record = panel.mode === 'view' && shelf.find((r) => r.id === panel.id)
    if (record && !source)
      return (
        <Dialog title="研读记录" onClose={close}>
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
        </Dialog>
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
          remove={
            deleteStudy
              ? () => {
                  deleteStudy(record.id)
                  if (shelf.length > 1) browse()
                  else close()
                }
              : undefined
          }
          resume={prepare ? (initial) => set({ mode: 'prepare', initial }) : undefined}
        />
      )
    return (
      <Dialog title="研读记录" onClose={close}>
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
              </span>
              {entry.model && <span className="muted cut">{entry.model}</span>}
              <time className="muted">{new Date(entry.created).toLocaleDateString('zh-CN')}</time>
              <ChevronRight size={15} aria-hidden />
            </button>
          ))}
        </div>
        {prepare && (
          <div className="actions">
            <button className="btn" onClick={start}>
              新建研读
            </button>
          </div>
        )}
      </Dialog>
    )
  }
  return { open: prepare ? start : shelf.length ? browse : undefined, dialog: content() }
}
