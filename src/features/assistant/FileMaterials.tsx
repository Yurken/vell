import { usePageRange } from './usePageRange'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, FileText } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import { acceptFiles, type LocalFile } from './chatFiles'
import { nameOf } from '../imports/files'
import { uid, type Paper } from '../../shared/model'
import { usePaperBytes } from '../workspace/usePapers'
import { usePdfDocument } from '../reader/usePdfDocument'
import type { Material } from './shared'
import { useLocalFile, useMaterialPage } from './useMaterials'

type Choice = {
  add?: (items: Material[]) => void
  onReading?: (value: boolean) => void
  selected: Material[]
  toggle: (item: Material) => void
}

function Excerpt({ selected, toggle, id, label, text, source, captureOrigin, pdfPage }: Choice & Material) {
  if (!text.trim())
    return (
      <p role="status" className="muted">
        没有可提取的文字。
      </p>
    )
  if (text.length > 64000)
    return (
      <p role="alert" className="red">
        文字超过 64,000 字符，请分段后再添加。
      </p>
    )
  return (
    <>
      <label className="row">
        <input
          type="checkbox"
          aria-label={label}
          checked={selected.some((item) => item.id === id)}
          onChange={() => toggle({ id, label, text, source, captureOrigin, pdfPage, external: true })}
        />
        <span className="fill cut" title={label}>
          {label}
        </span>
        <span className="muted">{text.length.toLocaleString()} 字符</span>
      </label>
      <p className="quote">{text}</p>
    </>
  )
}

type PdfProps = Choice & { data: Uint8Array; id: string; name: string; initial: number; projectFile: boolean }

function PageRange({
  pdf,
  id,
  name,
  add,
  projectFile,
  onReading,
}: {
  onReading?: Choice['onReading']
  projectFile: boolean
  pdf: PDFDocumentProxy
  id: string
  name: string
  add: NonNullable<Choice['add']>
}) {
  const state = usePageRange(pdf, id, name, add, projectFile, onReading)
  return (
    <>
      <div className="row">
        <input
          className="field fill"
          aria-label="多页范围"
          placeholder="页码，如 1-4, 7"
          value={state.range}
          disabled={state.busy}
          onChange={(e) => state.change(e.target.value)}
        />
        <button
          className="btn"
          disabled={state.busy || !state.range.trim()}
          onClick={() => void state.read()}
        >
          勾选多页
        </button>
        {!projectFile && pdf.numPages <= 64 && (
          <button className="btn" disabled={state.busy} onClick={() => void state.read('1-' + pdf.numPages)}>
            勾选全文
          </button>
        )}
      </div>
      {state.status && (
        <span className="muted" role="status">
          {state.status}
        </span>
      )}
    </>
  )
}

function Pages({ data, id, name, initial, projectFile, ...choice }: PdfProps) {
  const { pdf, message, unlock } = usePdfDocument(data)
  const [value, setValue] = useState(String(initial))
  const number = Number(value)
  const result = useMaterialPage(pdf, number)
  if (unlock) return <PdfUnlock unlock={unlock} message={message} />
  if (message)
    return (
      <p role="alert" className="red">
        {message}
      </p>
    )
  if (!pdf)
    return (
      <p role="status" className="muted">
        正在打开文献…
      </p>
    )
  const valid = Number.isInteger(number) && number >= 1 && number <= pdf.numPages
  return (
    <>
      <div className="row">
        <IconButton
          label="上一页"
          disabled={!valid || number <= 1}
          onClick={() => setValue(String(number - 1))}
        >
          <ChevronLeft />
        </IconButton>
        <input
          className="field material-page inline-value"
          type="number"
          aria-label="资料页码"
          min={1}
          max={pdf.numPages}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <span className="muted">/ {pdf.numPages}</span>
        <IconButton
          label="下一页"
          disabled={!valid || number >= pdf.numPages}
          onClick={() => setValue(String(number + 1))}
        >
          <ChevronRight />
        </IconButton>
        <span className="fill cut muted" title={name}>
          {name}
        </span>
      </div>
      {choice.add && (
        <PageRange
          pdf={pdf}
          id={id}
          name={name}
          add={choice.add}
          projectFile={projectFile}
          onReading={choice.onReading}
        />
      )}
      {!valid ? (
        <p className="red" role="alert">
          请输入有效页码
        </p>
      ) : result?.error ? (
        <p className="red" role="alert">
          {result.error}
        </p>
      ) : result?.text === undefined ? (
        <p role="status" className="muted">
          正在提取文字…
        </p>
      ) : (
        <Excerpt
          {...choice}
          id={id + '-' + number}
          label={name + ' · 第 ' + number + ' 页'}
          text={result.text}
          pdfPage={number}
          source={projectFile ? { paperId: id, page: number, quote: '' } : undefined}
        />
      )}
    </>
  )
}

export function FileMaterials({
  papers,
  pdfs = [],
  allowProjectRange,
  ...choice
}: Choice & { papers: Paper[]; pdfs?: LocalFile[]; allowProjectRange: boolean }) {
  const [file, setFile] = useState<LocalFile | undefined>(pdfs[0])
  const [paperId, setPaperId] = useState('')
  const paper = papers.find((item) => item.id === paperId)
  const local = useLocalFile(file)
  const project = usePaperBytes(paper?.id)
  const input = useRef<HTMLInputElement>(null)
  const error = local?.error ?? project?.error
  const data = local?.data ?? project?.bytes
  const id = local?.id ?? paper?.id
  const name = local?.name ?? paper?.title
  return (
    <>
      <div className="row">
        <input
          ref={input}
          hidden
          type="file"
          accept={acceptFiles}
          aria-label="选择本次文件"
          onChange={(e) => {
            const selected = e.target.files?.[0]
            if (!selected) return
            setFile({ input: selected, id: uid() })
            setPaperId('')
            e.target.value = ''
          }}
        />
        <button className="btn" onClick={() => input.current?.click()}>
          <FileText />
          选择文件
        </button>
        {papers.length > 0 && (
          <select
            className="field fill"
            aria-label="从项目选择 PDF"
            value={paperId}
            onChange={(e) => {
              setPaperId(e.target.value)
              setFile(undefined)
            }}
          >
            <option value="">或选择项目内的 PDF</option>
            {papers.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        )}
      </div>
      {pdfs.length > 1 && (
        <select
          className="field"
          aria-label="拖入的 PDF"
          value={file?.id ?? ''}
          onChange={(e) => {
            setFile(pdfs.find((p) => p.id === e.target.value))
            setPaperId('')
          }}
        >
          <option value="" disabled>
            选择拖入的 PDF
          </option>
          {pdfs.map((pdf, index) => (
            <option key={pdf.id} value={pdf.id}>
              {index + 1} · {nameOf(pdf.input)}
            </option>
          ))}
        </select>
      )}
      {!file && !paper ? (
        <p className="hint hint-parts">
          <strong>Vell 仅可按需查阅勾选的资料。</strong>
          <span>支持 PDF、DOCX、文本、表格、书目和图片。</span>
        </p>
      ) : error ? (
        <p className="red" role="alert">
          {error}
        </p>
      ) : data && id && name ? (
        <Pages
          key={id}
          id={id}
          data={data}
          name={name}
          initial={paper?.page ?? 1}
          projectFile={!!paper}
          {...choice}
          add={paper && !allowProjectRange ? undefined : choice.add}
        />
      ) : local?.text !== undefined ? (
        <Excerpt
          {...choice}
          id={local.id}
          label={local.name}
          text={local.text}
          captureOrigin={local.captureOrigin}
        />
      ) : (
        <p role="status" className="muted">
          正在读取文件…
        </p>
      )}
    </>
  )
}

export function PdfUnlock({ unlock, message }: { unlock: (password: string) => void; message?: string }) {
  return (
    <form
      className="row wrap"
      onSubmit={(e) => {
        e.preventDefault()
        const password = new FormData(e.currentTarget).get('password')
        e.currentTarget.reset()
        if (typeof password === 'string') unlock(password)
      }}
    >
      {message && (
        <p className="red" role="alert">
          {message}
        </p>
      )}
      <input
        type="password"
        name="password"
        className="field fill"
        required
        autoComplete="off"
        aria-label="PDF 密码"
        placeholder="PDF 密码"
      />
      <button className="btn">打开文献</button>
    </form>
  )
}
