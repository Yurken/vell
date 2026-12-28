import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Prepare } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { getText } from './usePdfFind'
import { maxStudyPages, readingMaterial, studyPages, studyPrompt, tasks, type Task } from './study'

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
}
export function StudyDialog({ pdf, paperId, title, page, close, prepare }: Props) {
  const [task, setTask] = useState<Task>('精读')
  const [language, setLanguage] = useState('中文')
  const [first, setFirst] = useState(String(page))
  const [length, setLength] = useState(1)
  const start = Number(first)
  const limit = Math.max(1, Math.min(maxStudyPages, pdf.numPages - start + 1))
  const count = Math.min(length, limit)
  const preview = usePreview(pdf, start, count)
  const materials = preview?.pages?.map(({ page, text }) =>
    readingMaterial(title, { paperId, page, quote: '' }, text),
  )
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
              {['中文', '英语', '日语', '德语', '法语', '西班牙语'].map((lang) => (
                <option key={lang}>{lang}</option>
              ))}
            </select>
          </label>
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
            close()
            prepare({ prompt, materials })
          }}
        >
          交给 Vell
        </button>
      </div>
    </Dialog>
  )
}
