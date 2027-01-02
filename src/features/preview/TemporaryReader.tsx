import { useRef, useState } from 'react'
import { FileText } from 'lucide-react'
import type { Workspace } from '../../shared/model'
import { Dialog, TaskPanel } from '../../shared/ui'
import { usePdfDocument } from '../reader/usePdfDocument'
import { PreviewSheet } from './PreviewSheet'
import { useTemporaryReading, type TemporaryReading } from './useTemporaryReading'
import { TemporaryTranslation } from './TemporaryTranslation'
import { projectNames } from '../workspace/globalPapers'
import './temporary.css'

type Props = {
  workspace: Workspace
  apiKey: string
  initial?: File | string
  blocked: boolean
  onClose: () => void
}

function Document({
  reading,
  destination,
  blocked,
}: {
  reading: TemporaryReading
  destination: string
  blocked: boolean
}) {
  const { pdf, unlock, message, retry } = usePdfDocument(reading.opened!.bytes)
  if (pdf) return <PreviewSheet {...{ pdf, reading, destination, blocked }} />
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

export function TemporaryReader({ workspace, onClose, initial, blocked, apiKey }: Props) {
  const [target, select] = useState(workspace.active)
  const [name, rename] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const reading = useTemporaryReading(initial, { id: target, name }, onClose)
  const { opened, loading, error, saving, choose, pending, translation } = reading
  const names = projectNames(workspace.projects)
  const destination = (target ? names.get(target) : name.trim()) ?? ''
  return (
    <>
      <TaskPanel placement="wide" title="临时阅读" onClose={reading.requestClose}>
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
              <select
                className="field cut"
                aria-label="目标项目"
                style={{ maxWidth: 180 }}
                value={target}
                disabled={saving || blocked}
                onChange={(e) => select(e.target.value)}
              >
                {workspace.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {names.get(p.id)}
                  </option>
                ))}
                <option value="">新建项目…</option>
              </select>
            )}
          </div>
          {!target && opened && (
            <input
              className="field"
              aria-label="新项目名称"
              placeholder="新项目名称"
              value={name}
              maxLength={100}
              disabled={saving}
              onChange={(e) => rename(e.target.value)}
            />
          )}
          {error && (
            <div className="red" role="alert">
              {error}
            </div>
          )}
          {opened && <Document key={opened.id} {...{ reading, destination, blocked }} />}
        </div>
      </TaskPanel>
      {translation && (
        <TemporaryTranslation
          source={translation}
          settings={workspace.settings}
          apiKey={apiKey}
          blocked={blocked}
          add={reading.add}
          close={() => reading.translate(undefined)}
        />
      )}
      {pending && (
        <Dialog title={pending.file ? '更换文献？' : '关闭临时阅读？'} onClose={reading.cancel}>
          <span>
            尚未保留的临时摘录和译文将丢失。{translation ? '进行中的翻译也会停止。' : ''}
            {reading.ocr ? '本次识字也会取消。' : ''}
          </span>
          <div className="actions">
            <button className="btn" data-focus onClick={reading.cancel}>
              继续阅读
            </button>
            <button className="btn" onClick={reading.discard}>
              {pending.file ? '放弃并更换' : '放弃并关闭'}
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
