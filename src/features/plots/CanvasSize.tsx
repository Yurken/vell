import { memo, useRef, useState } from 'react'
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
  const control = useRef<HTMLSelectElement>(null)
  const [draft, setDraft] = useState<{ width: string; height: string }>()
  const width = canvasWidth(d)
  const min = canvasMinimum(d)
  const current = width + ' × ' + d.height
  const error = draft && canvasSizeError(d, Number(draft.width), Number(draft.height))
  function close() {
    setDraft(undefined)
    control.current?.focus({ preventScroll: true })
  }
  function apply(w: number, h: number) {
    if (canvasSizeError(d, w, h)) return
    if (w !== width || h !== d.height) save({ ...d, canvasWidth: w, height: h })
    if (draft) close()
  }
  return (
    <>
      <select
        ref={control}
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
        <form
          aria-label="自定义画布尺寸"
          className="diagram-size-form row wrap"
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
            e.preventDefault()
            e.stopPropagation()
            close()
          }}
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            apply(Number(draft.width), Number(draft.height))
          }}
        >
          {(['width', 'height'] as const).map((axis) => (
            <label className="row" key={axis}>
              {axis === 'width' ? '宽度' : '高度'}
              <input
                className="field"
                aria-label={axis === 'width' ? '画布宽度' : '画布高度'}
                autoFocus={axis === 'width'}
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
          {error && (
            <p className="red" role="alert">
              {error}
            </p>
          )}
          <button type="button" className="btn" onClick={close}>
            取消
          </button>
          <button type="submit" className="btn primary" disabled={!!error}>
            应用
          </button>
        </form>
      )}
    </>
  )
})
