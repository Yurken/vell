import type { DrawingOptions } from './drawingPlan'

export function DrawingControls({
  value,
  change,
  replay = false,
  single = false,
}: {
  value: DrawingOptions
  change: (options: DrawingOptions) => void
  replay?: boolean
  single?: boolean
}) {
  return (
    <div className="row drawing-controls" role="group" aria-label="绘制方式">
      {!single && (
        <select
          aria-label="绘图光标"
          value={value.cursors}
          onChange={(e) => change({ ...value, cursors: Number(e.target.value) })}
        >
          <option value={0}>智能分配</option>
          <option value={1}>单光标</option>
          {[2, 3, 4, 5, 6, 7, 8].map((n) => (
            <option key={n} value={n}>
              {n} 个光标
            </option>
          ))}
        </select>
      )}
      <select
        aria-label="绘制速度"
        value={value.speed}
        onChange={(e) => change({ ...value, speed: Number(e.target.value) })}
      >
        <option value={1}>1×</option>
        <option value={2}>2×</option>
        <option value={4}>4×</option>
        {!replay && <option value={0}>直接完成</option>}
        {replay && !value.speed && <option value={0}>单步回放</option>}
      </select>
    </div>
  )
}
