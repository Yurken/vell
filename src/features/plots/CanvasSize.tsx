import { memo, useState } from 'react'
import { CancelEdit, Dialog } from '../../shared/Dialog'
import {
  canvasMinimum,
  canvasSizeError,
  canvasWidth,
  maxCanvasSide,
  minCanvasSide,
  type Diagram,
} from './diagram'

const presets = [
  ...[350, 450, 500, 600, 700, 800, 1000].map((h) => [1000, h]),
  [1920, 1080],
  [1080, 1920],
].map(([w, h]) => ({ w, h, name: w + ' × ' + h }))

type Props = { diagram: Diagram; save: (next: Diagram) => void }

export const CanvasSize = memo(function CanvasSize({ diagram: d, save }: Props) {
  const [draft, setDraft] = useState<{ width: string; height: string }>()
  const width = canvasWidth(d)
  const min = canvasMinimum(d)
  const current = width + ' × ' + d.height
  const error = draft && canvasSizeError(d, Number(draft.width), Number(draft.height))
  function apply(w: number, h: number) {
    if (canvasSizeError(d, w, h)) return
    if (w !== width || h !== d.height) save({ ...d, canvasWidth: w, height: h })
    setDraft(undefined)
  }
  return (
    <>
      <select
        aria-label="画布尺寸"
        value={current}
        onChange={(e) => {
          if (e.target.value === 'custom') {
            setDraft({ width: String(width), height: String(d.height) })
            return
          }
          const size = presets.find(({ name }) => name === e.target.value)
          if (size) apply(size.w, size.h)
        }}
      >
        <option value="custom">自定义尺寸…</option>
        {!presets.some(({ name }) => name === current) && <option>{current}</option>}
        {presets.map(({ name, w, h }) => (
          <option key={name} disabled={w < min.width || h < min.height}>
            {name}
          </option>
        ))}
      </select>
      {draft && (
        <Dialog compact title="自定义画布尺寸" onClose={() => setDraft(undefined)}>
          <form
            className="diagram-size-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              apply(Number(draft.width), Number(draft.height))
            }}
          >
            <div className="row">
              {(['width', 'height'] as const).map((axis) => (
                <label className="fill" key={axis}>
                  {axis === 'width' ? '宽度' : '高度'}
                  <input
                    className="field"
                    aria-label={axis === 'width' ? '画布宽度' : '画布高度'}
                    data-focus={axis === 'width' ? '' : undefined}
                    type="number"
                    inputMode="numeric"
                    min={minCanvasSide}
                    max={maxCanvasSide}
                    step={1}
                    value={draft[axis]}
                    onChange={(e) => setDraft({ ...draft, [axis]: e.target.value })}
                    onFocus={(e) => e.target.select()}
                  />
                </label>
              ))}
            </div>
            {error ? (
              <p className="red" role="alert">
                {error}
              </p>
            ) : (
              <p className="hint">从左上角调整边界，图中元素的位置和大小保持不变。</p>
            )}
            <div className="actions">
              <CancelEdit />
              <button type="submit" className="btn primary" disabled={!!error}>
                应用
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  )
})
