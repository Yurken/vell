import { FileButton } from '../../shared/FileButton'
import { ImagePlus, X } from 'lucide-react'
import { TaskPanel, IconButton } from '../../shared/ui'
import { WebClip } from '../web/WebClip'
import { OcrPanel } from '../reader/OcrPanel'
import { QuickSelectionSettings } from './QuickSelectionSettings'
import { CaptureTarget } from './CaptureTarget'
import { useCaptureQuestion, TemporaryQuestion } from '../preview/TemporaryQuestion'
import { useQuickCapture, type QuickCaptureProps } from './useQuickCapture'

export function CaptureDialog(props: QuickCaptureProps) {
  const { workspace, onClose, image, webFile, onInsert } = props
  const { ask, question } = useCaptureQuestion(props)
  const q = useQuickCapture({ ...props, prepare: ask })
  const { target, text, file, locked } = q
  if (q.web)
    return (
      <WebClip
        initial={text}
        file={webFile}
        target={target}
        onBack={webFile ? onClose : () => q.selectWeb(false)}
        save={(web) => void target.save([{ text: web.quote, web }])}
      />
    )
  return (
    <TaskPanel placement="top"
      title="快速摘录"
      onClose={() => {
        if (!target.busy) onClose()
      }}
      draft={target.busy ? undefined : q.draft}
      baseline={{ text: '', title: '', ocr: undefined, attached: false, name: '' }}
    >
      <CaptureTarget target={target} />
      <textarea
        className="field"
        data-focus
        rows={file ? 3 : 5}
        style={{ minHeight: '5.5em' }}
        aria-label="摘录内容"
        placeholder="粘贴文字、网页链接或截图"
        value={text}
        disabled={target.busy}
        onChange={(e) => q.setText(e.target.value)}
        onPaste={(e) => {
          const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'))
          if (file) {
            e.preventDefault()
            q.attach(file)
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
              value={q.title}
              disabled={target.busy}
              onChange={(e) => q.setTitle(e.target.value)}
            />
            <IconButton label="移除截图" disabled={locked} onClick={() => q.attach()}>
              <X />
            </IconButton>
          </div>
          {q.preview && (
            <img
              src={q.preview}
              style={{ maxHeight: 'min(170px, 22vh)', objectFit: 'contain' }}
              alt="截图预览"
            />
          )}
          <OcrPanel
            image={file}
            disabled={target.busy}
            prepare={target.current ? ask : undefined}
            close={onClose}
            onResult={q.setOcr}
            onPending={q.setReading}
            action={text.trim() ? '追加到摘录' : '填入摘录'}
            append={q.append}
          />
          <span className="hint">
            {q.draft.ocr?.trim()
              ? '保存时将识别结果追加到摘录。'
              : '图片将作为单页 PDF 存入文献库，并关联到笔记。'}
          </span>
        </>
      ) : (
        <div className="row wrap">
          <button className="btn" disabled={locked} onClick={() => q.selectWeb(true)}>
            网页摘录
          </button>
          <FileButton
            label="选择图片"
            accept="image/png,image/jpeg,image/webp"
            disabled={locked}
            select={q.attach}
          >
            <ImagePlus /> 添加图片
          </FileButton>
        </div>
      )}
      {!image && (
        <QuickSelectionSettings
          enabled={!!workspace.desktopShortcut}
          selection={workspace.selectionShortcut}
          disabled={locked}
        />
      )}
      {target.error && <div role="alert">{target.error}</div>}
      <div className="actions wrap">
        {!file && target.current && (
          <>
            <button className="btn" disabled={!text.trim() || locked} onClick={() => q.ask(true)}>
              翻译
            </button>
            <button className="btn" disabled={!text.trim() || locked} onClick={() => q.ask(false)}>
              解读摘录
            </button>
            {onInsert && (
              <button className="btn" disabled={!text.trim() || locked} onClick={q.insert}>
                用于文稿
              </button>
            )}
          </>
        )}
        <button
          className="btn primary"
          disabled={(!text.trim() && !file) || target.disabled || locked}
          onClick={() => void q.save()}
        >
          存为笔记
        </button>
      </div>
      {question && <TemporaryQuestion {...question} append={q.append} />}
    </TaskPanel>
  )
}
