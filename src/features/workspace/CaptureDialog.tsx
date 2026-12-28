import { restorePaper } from '../library/removal'
import { useEffect, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { ImagePlus, X } from 'lucide-react'
import { Dialog, IconButton } from '../../shared/ui'
import type { Project, EditProject, Prepare, Source, WebExcerpt } from '../../shared/model'
import { WebClip } from '../web/WebClip'
import { OcrPanel } from '../reader/OcrPanel'
import { captureFile } from './capture'
import { importOne } from './usePapers'
import { changeShortcut } from './useCapture'
import { createPaper } from './shared'

type Props = {
  image?: File
  project: Project
  edit: EditProject
  prepare: Prepare
  selection?: boolean
  onInsert?: (item: { text: string }) => void
  enabled: boolean
  onClose: () => void
  onPage: (page: WebExcerpt) => void
  onNote: (text: string, source?: Source) => void
}
export function CaptureDialog({
  image,
  project,
  edit,
  prepare,
  enabled,
  selection,
  onClose,
  onNote,
  onPage,
  onInsert,
}: Props) {
  const [web, selectWeb] = useState(false)
  const [text, setText] = useState('')
  const [title, setTitle] = useState('')
  const [file, attach] = useState<File | undefined>(image)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const desktop = isTauri()
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  const perform = async (task: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError(typeof e === 'string' ? e : e instanceof Error ? e.message : '操作失败，请重试。')
    } finally {
      setBusy(false)
    }
  }
  const save = async () => {
    let source: Source | undefined
    const name = title.trim() || '截图 ' + new Date().toLocaleDateString('sv-SE')
    if (file) {
      const image = await captureFile(file, name)
      const saved = await importOne(image)
      edit((p) => {
        if (!restorePaper(p, saved.id)) p.papers.unshift(createPaper(saved.id, saved.name, saved.size))
      })
      source = { paperId: saved.id, page: 1, quote: '', rect: { x: 0, y: 0, w: 1, h: 1 } }
    }
    onClose()
    onNote(text.trim() || name, source)
  }
  const handle = (translate: boolean) => {
    onClose()
    prepare({
      prompt: translate ? '翻译以下学术文本，保留引文、术语和数值。' : '请解释摘录中的关键观点。',
      materials: [{ label: '快速摘录', text: text.trim() }],
    })
  }
  if (web)
    return (
      <WebClip
        initial={text}
        onBack={() => selectWeb(false)}
        save={(page) => {
          onClose()
          onPage(page)
        }}
      />
    )
  return (
    <Dialog
      title="快速摘录"
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <span className="cut muted">{project.name}</span>
      <textarea
        className="field"
        data-focus
        rows={5}
        aria-label="摘录内容"
        placeholder="粘贴文字、网页链接或截图"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const image = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'))
          if (image) {
            e.preventDefault()
            attach(image)
          }
        }}
      />
      {file ? (
        <>
          <div className="row">
            <input
              className="field fill"
              aria-label="截图标题"
              placeholder="截图标题"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <IconButton label="移除截图" onClick={() => attach(undefined)}>
              <X />
            </IconButton>
          </div>
          {preview && <img src={preview} style={{ maxHeight: 190, objectFit: 'contain' }} alt="截图预览" />}
          <OcrPanel
            key={preview}
            image={file}
            disabled={busy}
            prepare={prepare}
            close={onClose}
            action={text.trim() ? '追加到摘录' : '填入摘录'}
            append={(value) => setText((t) => [t.trimEnd(), value].filter(Boolean).join('\n\n'))}
          />
          <span className="muted">图片将作为单页 PDF 存入文献库，并关联到笔记。</span>
        </>
      ) : (
        <div className="row wrap">
          <button className="btn" disabled={busy} onClick={() => selectWeb(true)}>
            网页摘录
          </button>
          <label className="row fill">
            <ImagePlus />
            添加图片
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => attach(e.target.files?.[0])}
            />
          </label>
        </div>
      )}
      {desktop && !image && (
        <label className="row">
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy}
            onChange={() => void perform(() => changeShortcut(!enabled))}
          />
          系统快捷键 <kbd>{/Mac/.test(navigator.platform) ? '⌥ ⇧ V' : 'Alt + Shift + V'}</kbd>
        </label>
      )}
      {desktop && !image && enabled && (
        <label className="row">
          <input
            type="checkbox"
            checked={!!selection}
            disabled={busy}
            onChange={() => void perform(() => changeShortcut(true, !selection))}
          />
          按快捷键时带入其他应用的只读选区
        </label>
      )}
      {desktop && !image && enabled && selection && (
        <span className="muted">
          {/Mac/.test(navigator.platform) ? '需已允许 Vell 使用辅助功能。' : ''}无法读取时可手动粘贴。
        </span>
      )}
      {error && <div role="alert">{error}</div>}
      <div className="actions">
        {!file && (
          <>
            <button className="btn" disabled={!text.trim() || busy} onClick={() => handle(true)}>
              翻译
            </button>
            <button className="btn" disabled={!text.trim() || busy} onClick={() => handle(false)}>
              询问 Vell
            </button>
            {onInsert && (
              <button
                className="btn"
                disabled={!text.trim() || busy}
                onClick={() => {
                  onClose()
                  onInsert({ text: text.trim() })
                }}
              >
                用于文稿
              </button>
            )}
          </>
        )}
        <button
          className="btn primary"
          disabled={(!text.trim() && !file) || busy}
          onClick={() => void perform(save)}
        >
          存为笔记
        </button>
      </div>
    </Dialog>
  )
}
