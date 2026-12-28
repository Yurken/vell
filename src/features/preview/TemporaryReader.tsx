import { useRef } from 'react'
import { FileText } from 'lucide-react'
import type { Project } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { usePdfDocument } from '../reader/usePdfDocument'
import { PreviewSheet } from './PreviewSheet'
import { useTemporaryFile, type KeepPDF, type RetainPDF } from './useTemporaryFile'
import './temporary.css'

type Props = {
  project: Project
  onClose: () => void
  keep: KeepPDF
}

function Document({ bytes, retain, saving }: { bytes: Uint8Array; retain: RetainPDF; saving: boolean }) {
  const { pdf, unlock, message, retry } = usePdfDocument(bytes)
  if (pdf) return <PreviewSheet pdf={pdf} retain={retain} saving={saving} />
  if (unlock)
    return (
      <form
        className="rd-password"
        onSubmit={(e) => {
          e.preventDefault()
          const password = new FormData(e.currentTarget).get('password')
          e.currentTarget.reset()
          if (typeof password === 'string') unlock(password)
        }}
      >
        {message && (
          <span className="red" role="alert">
            {message}
          </span>
        )}
        <input
          className="field"
          aria-label="PDF 密码"
          name="password"
          type="password"
          required
          autoFocus
          autoComplete="off"
        />
        <button className="btn primary">打开文献</button>
      </form>
    )
  if (message)
    return (
      <div role="alert" className="row">
        <span className="red">{message}</span>
        <button className="btn" onClick={retry}>
          重试
        </button>
      </div>
    )
  return (
    <div className="muted" role="status">
      正在打开文献…
    </div>
  )
}

export function TemporaryReader({ project, onClose, keep }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const { opened, loading, error, saving, choose, retain } = useTemporaryFile(keep, onClose)
  return (
    <Dialog
      title="临时阅读"
      onClose={() => {
        if (!saving) onClose()
      }}
    >
      <div
        data-temporary-reader
        className="temporary-reader stack"
        onDragOver={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void choose(e.dataTransfer.files[0])
        }}
      >
        <input
          type="file"
          hidden
          ref={input}
          accept="application/pdf,.pdf"
          aria-label="选择临时 PDF"
          onChange={(e) => {
            void choose(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <div className="row wrap">
          <button data-focus className="btn" disabled={saving} onClick={() => input.current?.click()}>
            <FileText />
            {opened ? '更换 PDF' : '选择 PDF'}
          </button>
          <span className="fill cut" title={opened?.file.name}>
            {opened?.file.name ?? (loading ? '读取中…' : '关闭后不保存')}
          </span>
          {opened && (
            <span className="muted cut" title={project.name}>
              {project.name}
            </span>
          )}
        </div>
        {error && (
          <div className="red" role="alert">
            {error}
          </div>
        )}
        {opened && <Document bytes={opened.bytes} retain={retain} saving={saving} />}
      </div>
    </Dialog>
  )
}
