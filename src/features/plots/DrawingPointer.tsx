import './liveDrawing.css'

type Props = {
  x: number
  y: number
  color: string
  cursor?: number
  time: number
  travel: number
  action: number
}
export function DrawingPointer({ x, y, color, cursor, time, travel, action }: Props) {
  return (
    <div
      className="drawing-pointer"
      aria-hidden
      data-cursor={(cursor ?? 0) + 1}
      data-left={x > 0.8 || undefined}
      data-up={y > 0.84 || undefined}
      style={{ color, left: x * 100 + '%', top: y * 100 + '%', opacity: Math.min(1, 0.5 + time * 6) }}
    >
      {travel === 1 && action < 1 && (
        <i
          style={{
            opacity: 1 - action,
            transform: 'translate(-50%,-50%) scale(' + (0.52 + action * 0.8) + ')',
          }}
        />
      )}
      <svg width="20" height="23" viewBox="0 0 20 23">
        <path
          d="M1 1 18 12.3 9.8 13.2 5.4 21Z"
          fill="currentColor"
          stroke="#fff"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
      <span style={{ backgroundColor: color }}>
        <b>Vell</b>
        {cursor !== undefined && ' ' + (cursor + 1)}
      </span>
    </div>
  )
}
