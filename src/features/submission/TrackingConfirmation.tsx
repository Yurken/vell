import { TaskPanel } from '../../shared/ui'
import type { TrackingOffer } from './reviewTracking'

type Props = { offer: TrackingOffer; close: () => void; confirm: () => void }
export function TrackingConfirmation({ offer, close, confirm }: Props) {
  const { switching, number, row, priorText, priorRun, priorResult } = offer
  return (
    <TaskPanel title={switching ? '切换补充实验' : '更改实验跟踪'} onClose={close}>
      {switching && <blockquote className="sub-text sub-request">{priorText}</blockquote>}
      {priorRun && <span className="sub-text">当前跟踪 · {priorRun}</span>}
      {priorResult && <span className="sub-text">将取消选中 · {priorResult}</span>}
      <strong className="sub-text">
        意见 {number} · {row.displayTitle ?? row.title}
      </strong>
      <span className="hint">
        {switching && <strong>将结束上一条意见的补充实验。</strong>}已有实验记录和回复保持不变。
      </span>
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" onClick={confirm}>
          {switching ? '切换到意见 ' + number : '确认更改'}
        </button>
      </div>
    </TaskPanel>
  )
}
