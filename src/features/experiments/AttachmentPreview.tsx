import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Attachment } from '../../shared/model'
import { IconButton } from '../../shared/ui'
import { readAttachment } from '../attachments/files'
import { StudyOriginal } from '../reader/StudyOriginal'
import { usePdfDocument } from '../reader/usePdfDocument'
import { attachmentError } from './attachmentLinks'
import '../reader/study.css'
import '../reader/reader.css'

type Payload = { url: string } | { bytes: Uint8Array } | { error: string }

function usePreview({ id, name, kind, size }: Attachment) {
  const [result, set] = useState<Payload>()
  const [attempt, load] = useState(0)
  useEffect(() => {
    let current = true
    let url: string | undefined
    void readAttachment({ id, name, kind, size })
      .then((bytes) => {
        if (!current) return
        if (kind === 'pdf') set({ bytes })
        else {
          url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))
          set({ url })
        }
      })
      .catch((error) => {
        if (current) set({ error: attachmentError(error, '附件暂时无法读取，请重新选择文件。') })
      })
    return () => {
      current = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [id, name, kind, size, attempt])
  return {
    result,
    retry: () => {
      set(undefined)
      load((n) => n + 1)
    },
    failed: () => set({ error: '图片无法显示，请检查文件。' }),
  }
}

type Pagination = { page: number; changePage: (page: number) => void }

function AttachmentPdf({ bytes, page, changePage: set }: { bytes: Uint8Array } & Pagination) {
  const { pdf, message, unlock, retry } = usePdfDocument(bytes)
  if (unlock)
    return (
      <form
        className="row wrap"
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          const password = new FormData(form).get('password')
          form.reset()
          if (typeof password === 'string') unlock(password)
        }}
      >
        {message && (
          <span role="alert" className="red">
            {message}
          </span>
        )}
        <input
          type="password"
          required
          name="password"
          className="field fill"
          autoComplete="off"
          aria-label="PDF 密码"
          placeholder="PDF 密码"
        />
        <button className="btn primary">打开 PDF</button>
      </form>
    )
  if (message) return <Failure message={message} retry={retry} />
  if (!pdf) return <span role="status">正在打开 PDF…</span>
  return (
    <>
      <StudyOriginal pdf={pdf} page={page} />
      <div className="row exp-file-pages">
        <IconButton label="上一页" disabled={page === 1} onClick={() => set(page - 1)}>
          <ChevronLeft />
        </IconButton>
        <input
          key={page}
          aria-label="附件页码"
          className="field inline-value"
          type="number"
          min={1}
          max={pdf.numPages}
          defaultValue={page}
          onBlur={(event) => {
            const field = event.currentTarget
            if (field.validity.valid && field.value) set(field.valueAsNumber)
            else field.value = String(page)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
        <span className="muted">/ {pdf.numPages}</span>
        <IconButton label="下一页" disabled={page === pdf.numPages} onClick={() => set(page + 1)}>
          <ChevronRight />
        </IconButton>
      </div>
    </>
  )
}

function Failure({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="row" role="alert">
      <span className="red fill">{message}</span>
      <button className="btn" onClick={retry}>
        重试
      </button>
    </div>
  )
}

export default function AttachmentPreview({ file, ...pagination }: { file: Attachment } & Pagination) {
  const { result, retry, failed } = usePreview(file)
  if (!result) return <span role="status">正在读取附件…</span>
  if ('error' in result) return <Failure message={result.error} retry={retry} />
  if ('bytes' in result) return <AttachmentPdf bytes={result.bytes} {...pagination} />
  return <img alt={file.name} src={result.url} onError={failed} />
}
