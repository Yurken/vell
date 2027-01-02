import { useMemo, useRef, useState } from 'react'
import { AnswerMarkdown } from '../assistant/AnswerMarkdown'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { Workflow, ChevronLeft, ChevronRight, Trash2, List } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { StudyRecord, StudyTarget } from '../../shared/model'
import { Dialog, TaskPanel, IconButton } from '../../shared/ui'
import { StudyOriginal } from './StudyOriginal'
import { endPage, nextStudy, rangeLabel, studySections, studySource, taskLabel } from './studyRecords'
import type { ReaderProps } from './shared'

type Props = Pick<
  ReaderProps,
  'onClip' | 'onInsert' | 'onMore' | 'studyPage' | 'studyAction' | 'studyUsage'
> & {
  pdf: PDFDocumentProxy
  record: StudyRecord
  close: () => void
  browse: () => void
  remove?: () => void
  diagram?: (page: number) => void
  resume?: (target: StudyTarget) => void
}

function useCopy() {
  const article = useRef<HTMLElement>(null)
  const [message, set] = useState('')
  async function copy(text: string) {
    const node = article.current
    if (!node) return
    try {
      await navigator.clipboard.writeText(text)
      if (article.current === node) set('已复制')
    } catch {
      if (article.current !== node) return
      const range = document.createRange()
      range.selectNodeContents(node)
      const selected = window.getSelection()
      selected?.removeAllRanges()
      selected?.addRange(range)
      set('请使用系统复制快捷键')
    }
  }
  return { article, copy, message, clear: () => set('') }
}

export function StudyComparison({
  pdf,
  record,
  studyPage,
  studyAction,
  studyUsage,
  onClip,
  onInsert,
  onMore,
  close,
  browse,
  remove,
  resume,
  diagram,
}: Props) {
  const initial = studySource(record, studyPage)?.page
  const [page, setPage] = useState(initial ?? record.start)
  const [manual, assign] = useState<number | undefined>(initial)
  const [original, show] = useState(false)
  const [deleting, confirm] = useState(false)
  const linked = deleting ? (studyUsage?.(record) ?? 0) : 0
  const clipboard = useCopy()
  const sections = useMemo(() => studySections(record), [record])
  const result = sections?.[page - record.start] ?? record.text
  const subject = record.task === '翻译' ? '译文' : record.task
  const source = studySource(record, sections ? page : manual)
  const next = nextStudy(record, pdf.numPages)
  const pages = Array.from({ length: record.count }, (_, i) => record.start + i)
  function turn(value: number) {
    setPage(value)
    assign(undefined)
    clipboard.clear()
  }
  function transfer(action: ReaderProps['onClip']) {
    if (!source) return
    close()
    action(source, result)
  }
  return (
    <TaskPanel placement="wide" title="研读对照" onClose={close}>
      <div className="rd-study-comparison" data-original={original}>
        <div className="row wrap rd-study-navigation">
          <IconButton label="研读记录" onClick={browse}>
            <List />
          </IconButton>
          <span className="cut fill" title={record.model}>
            {taskLabel(record)} · {rangeLabel(record)}
          </span>
          {record.count > 1 && (
            <div className="row">
              <IconButton label="上一来源页" disabled={page === record.start} onClick={() => turn(page - 1)}>
                <ChevronLeft />
              </IconButton>
              <select
                className="inline-value"
                aria-label="查看来源页"
                value={page}
                onChange={(e) => turn(Number(e.target.value))}
              >
                {pages.map((n) => (
                  <option key={n} value={n}>
                    第 {n} 页
                  </option>
                ))}
              </select>
              <IconButton
                label="下一来源页"
                disabled={page === endPage(record)}
                onClick={() => turn(page + 1)}
              >
                <ChevronRight />
              </IconButton>
            </div>
          )}
          {diagram && (
            <ToolbarIcon label="架构图解" onClick={() => diagram(page)}>
              <Workflow />
            </ToolbarIcon>
          )}
          {remove && (
            <IconButton label="删除研读记录" onClick={() => confirm(true)}>
              <Trash2 />
            </IconButton>
          )}
        </div>
        <div className="segments rd-study-tabs">
          <button aria-pressed={original} onClick={() => show(true)}>
            原文
          </button>
          <button aria-pressed={!original} onClick={() => show(false)}>
            {subject}
          </button>
        </div>
        <div className="rd-study-columns">
          <StudyOriginal pdf={pdf} page={page} paperId={record.paperId} onMore={onMore} />
          <div className="rd-study-result">
            <div className="row">
              <strong className="fill">
                {subject} · {sections ? '第 ' + page + ' 页' : '整段 ' + rangeLabel(record)}
              </strong>
              <button className="ghost" onClick={() => clipboard.copy(result)}>
                复制
              </button>
            </div>
            <article
              ref={clipboard.article}
              className="rd-study-body"
              key={sections ? page : 'whole'}
              aria-label={subject}
              tabIndex={0}
            >
              <AnswerMarkdown text={result} />
            </article>
          </div>
        </div>
        <div className="row wrap rd-study-actions">
          {next && resume && (
            <button className="btn" aria-label="继续研读" onClick={() => resume(next)}>
              继续研读 · {rangeLabel(next)}
            </button>
          )}
          <span className="muted fill" role="status">
            {clipboard.message}
          </span>
          {!sections && (
            <select
              className="inline-value"
              aria-label="对应页"
              value={manual ?? ''}
              onChange={(e) => {
                const n = Number(e.target.value)
                if (n) setPage(n)
                assign(n || undefined)
              }}
            >
              <option value="">指定对应页</option>
              {pages.map((n) => (
                <option key={n} value={n}>
                  对应第 {n} 页
                </option>
              ))}
            </select>
          )}
          {record.task === '复现提纲' && studyAction?.(record, source?.page, close)}
          <button className="btn" disabled={!source} onClick={() => transfer(onClip)}>
            存为笔记
          </button>
          <button className="btn primary" disabled={!source} onClick={() => transfer(onInsert)}>
            用于文稿
          </button>
        </div>
      </div>
      {deleting && remove && (
        <Dialog title="删除研读记录？" onClose={() => confirm(false)}>
          <p>
            {taskLabel(record)} · {rangeLabel(record)}
          </p>
          <p>已存入笔记和文稿的内容会保留。</p>
          {linked > 0 && <p>{linked} 条实验记录会保留，删除后无法再从实验打开这份提纲。</p>}
          <div className="actions">
            <button className="btn" data-focus onClick={() => confirm(false)}>
              取消
            </button>
            <button className="btn primary" onClick={remove}>
              确认删除
            </button>
          </div>
        </Dialog>
      )}
    </TaskPanel>
  )
}
