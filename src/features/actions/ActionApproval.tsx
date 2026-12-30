import { useEffect, useState, useSyncExternalStore } from 'react'
import { Dialog } from '../../shared/ui'
import { ConsentNotice, ModelOptions } from '../assistant/ModelSelector'
import { ChatImages } from '../assistant/ChatImages'
import { useImagePaste, type ChatImage, type ReservedImage } from '../assistant/useImagePaste'
import type { ModelSwitch } from '../assistant/useModelSwitch'
import { DiagramSvg } from '../plots/DiagramSvg'
import { DrawingControls } from '../plots/DrawingControls'
import { snapshot, subscribe } from './approval'
import './approval.css'

export function ActionApproval({ projectId, models }: { projectId: string; models: ModelSwitch }) {
  const item = useSyncExternalStore(subscribe, snapshot)
  useEffect(
    () => () => {
      if (item) item.respond(false)
    },
    [item, projectId],
  )
  if (!item || item.projectId !== projectId) return null
  if (item.reservedImages) return <PasteApproval item={item} reserved={item.reservedImages} />
  return <ReviewDialog item={item} models={models} />
}

function PasteApproval({
  item,
  reserved,
}: {
  item: NonNullable<ReturnType<typeof snapshot>>
  reserved: ReservedImage[]
}) {
  const [images, setImages] = useState<ChatImage[]>([])
  const [error, report] = useState('')
  const paste = useImagePaste(
    [...reserved, ...images],
    (items) => {
      report('')
      setImages((previous) => [...previous, ...items])
    },
    report,
  )
  const close = () => item.respond(false)
  return (
    <Dialog title={item.title} onClose={close}>
      <div className="muted scope-label">
        {item.origin} · {item.project}
      </div>
      <p>{item.description}</p>
      <ChatImages
        images={images}
        reserved={reserved}
        remove={(id) => setImages(images.filter((image) => image.id !== id))}
      />
      <textarea
        className="field"
        data-focus
        aria-label="粘贴图片"
        placeholder="在此粘贴图片"
        value=""
        onChange={() => report('这里只接收图片，请在对话框中输入文字。')}
        onPaste={paste.onPaste}
      />
      {paste.reading && <span role="status">正在读取图片…</span>}
      {error && (
        <span role="alert" className="red">
          {error}
        </span>
      )}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={paste.reading || !images.length}
          onClick={() => item.respond({ images })}
        >
          {item.button}
        </button>
      </div>
    </Dialog>
  )
}

function ReviewDialog({
  item,
  models,
}: {
  item: NonNullable<ReturnType<typeof snapshot>>
  models: ModelSwitch
}) {
  const [file, choose] = useState<File>()
  const [drawing, setDrawing] = useState(item.drawing)
  const [modelId, setModelId] = useState('')
  const target = item.chooseModel && models.options.find((p) => p !== models.current && p.id === modelId)
  const undo = item.chooseModel && !!models.next && modelId === 'cancel'
  const consent = target && models.requiresConsent(target)
  const close = () => item.respond(false)
  function confirm() {
    if (drawing) {
      item.respond({ drawing })
    } else if (undo) {
      item.respond({
        switchModel: () => {
          models.cancel()
          return { status: 'cancelled', message: '已撤销下轮模型切换。' }
        },
      })
    } else if (target) {
      item.respond({ switchModel: (shared) => models.choose(target, true, { shared }) })
    } else item.respond(file ?? true)
  }
  return (
    <Dialog title={item.title} onClose={close}>
      <div className="muted scope-label">
        {item.origin} · {item.project}
      </div>
      <div className="scroller results stack" tabIndex={0}>
        <p>{item.description}</p>
        {item.chooseModel &&
          (models.options.some((p) => p !== models.current) ? (
            <>
              {models.next && <p>已选下轮模型，可改选或撤销切换。</p>}
              <select
                className="field"
                aria-label="目标模型"
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
              >
                <option disabled value="">
                  选择已保存的模型
                </option>
                <ModelOptions models={models} alternatives />
                {models.next && <option value="cancel">撤销切换</option>}
              </select>
              {target && consent && <ConsentNotice target={target} />}
            </>
          ) : (
            <p>没有其他已保存的模型，请先在模型设置中添加。</p>
          ))}
        {item.diagram && (
          <div className="action-drawing">
            <DiagramSvg diagram={item.diagram} />
          </div>
        )}
        {item.fields.length > 0 && (
          <dl className="action-fields">
            {item.fields.map(([key, value], i) => (
              <div key={i}>
                <dt className="muted">{key}</dt>
                <dd>{value || '（空）'}</dd>
              </div>
            ))}
          </dl>
        )}
        {item.accept && (
          <input
            type="file"
            aria-label="选择本机文件"
            accept={item.accept}
            onChange={(e) => choose(e.target.files?.[0])}
          />
        )}
      </div>
      <div className="actions wrap">
        {drawing && <DrawingControls value={drawing} change={setDrawing} replay={item.replay} />}
        <button className="btn" data-focus onClick={close}>
          取消
        </button>
        <button
          className={item.destructive ? 'btn red' : 'btn primary'}
          disabled={(!!item.accept && !file) || (!!item.chooseModel && !target && !undo)}
          onClick={confirm}
        >
          {undo ? '确认撤销' : consent ? '允许并切换' : item.button}
        </button>
      </div>
    </Dialog>
  )
}
