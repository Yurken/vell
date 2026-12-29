import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Prepare, StudyTarget } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { getText } from './usePdfFind'
import { maxStudyPages, studyMaterials, studyPages, studyPrompt, tasks, type Task } from './study'

type Preview = {
  start: number
  count: number
  pages?: Awaited<ReturnType<typeof studyPages>>
  error?: string
}
function usePreview(pdf: PDFDocumentProxy, start: number, count: number) {
  const [preview, setPreview] = useState<Preview>()
  useEffect(() => {
    let stopped = false
    studyPages(start, count, pdf.numPages, (n) => getText(pdf, n))
      .then((pages) => {
        if (!stopped) setPreview({ start, count, pages })
      })
      .catch((e: Error) => {
        if (!stopped) setPreview({ start, count, error: e.message })
      })
    return () => {
      stopped = true
    }
  }, [pdf, start, count])
  return preview?.start === start && preview.count === count ? preview : undefined
}

type Props = {
  pdf: PDFDocumentProxy
  paperId: string
  title: string
  page: number
  close: () => void
  prepare: Prepare
  initial?: StudyTarget
  diagram?: (page: number) => void
  records: number
  browse: () => void
}
export function StudyDialog({
  pdf,
  paperId,
  title,
  page,
  close,
  prepare,
  initial,
  records,
  browse,
  diagram,
}: Props) {
  const [task, setTask] = useState<Task>(initial?.task ?? '精读')
  const [language, setLanguage] = useState(initial?.language || '中文')
  const languages = new Set(['中文', '英语', '日语', '德语', '法语', '西班牙语'])
  if (initial?.language) languages.add(initial.language)
  const [first, setFirst] = useState(String(initial?.start ?? page))
  const [length, setLength] = useState(initial?.count ?? 1)
  const start = Number(first)
  const limit = Math.max(1, Math.min(maxStudyPages, pdf.numPages - start + 1))
  const count = Math.min(length, limit)
  const preview = usePreview(pdf, start, count)
  const target: StudyTarget = { paperId, start, count, task, ...(task === '翻译' && { language }) }
  const materials = preview?.pages && studyMaterials(title, target, preview.pages)
  const prompt = studyPrompt(task, language)
  const tooLong =
    materials &&
    materials.reduce((size, item) => size + item.label.length + item.text.length + 64, prompt.length) > 64000
  return (
    <Dialog title="研读文献" onClose={close}>
      <div className="row wrap">
        <div className="segments">
          {tasks.map((t) => (
            <button key={t} aria-pressed={task === t} onClick={() => setTask(t)}>
              {t}
            </button>
          ))}
          {diagram && (
            <button
              onClick={() =>
                diagram(Number.isInteger(start) && start > 0 && start <= pdf.numPages ? start : page)
              }
            >
              架构图解
            </button>
          )}
        </div>
        {task === '翻译' && (
          <label className="row">
            译为
            <select
              className="field"
              aria-label="目标语言"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              {[...languages].map((lang) => (
                <option key={lang}>{lang}</option>
              ))}
            </select>
          </label>
        )}
        {!!records && (
          <button className="ghost rd-study-saved" onClick={browse}>
            已保留 · {records}
          </button>
        )}
      </div>
      <div className="rd-range row wrap">
        <label className="row">
          起始页
          <input
            className="field"
            type="number"
            min={1}
            max={pdf.numPages}
            aria-label="起始页"
            value={first}
            onChange={(e) => setFirst(e.target.value)}
          />
        </label>
        <label className="row">
          页数
          <select
            className="field"
            aria-label="页数"
            value={count}
            onChange={(e) => setLength(Number(e.target.value))}
          >
            {Array.from({ length: limit }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
        <span className="muted">共 {pdf.numPages} 页</span>
      </div>
      <div className="rd-preview" aria-label="资料预览">
        {!preview ? (
          <span role="status">读取中…</span>
        ) : preview.error ? (
          <span role="alert">{preview.error}</span>
        ) : (
          materials?.map((m, i) => (
            <details key={m.label} open={i === 0}>
              <summary>{m.label}</summary>
              <div>{m.text}</div>
            </details>
          ))
        )}
      </div>
      {tooLong && <div role="alert">材料超过单次输入上限，请减少页数或选择原文。</div>}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={!materials || tooLong}
          onClick={() => {
            if (!materials || tooLong) return
            prepare({ prompt, materials, isolated: true, onAccepted: close })
          }}
        >
          交给 Vell
        </button>
      </div>
    </Dialog>
  )
}
