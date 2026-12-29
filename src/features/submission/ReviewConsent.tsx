import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import type { AssistantMaterial, Prepare } from '../../shared/model'

type Props = {
  materials: AssistantMaterial[]
  prepare: Prepare
  cancel: () => void
}
export function ReviewConsent({ materials, prepare, cancel }: Props) {
  const [approved, select] = useState<number[]>([])
  const selected = materials.filter((_, i) => approved.includes(i))
  return (
    <Dialog title="选择核对资料" onClose={cancel}>
      <div className="scroller stack results">
        {materials.map((item, i) => (
          <div key={i} className="stack sub-record">
            <label className="row">
              <input
                type="checkbox"
                checked={approved.includes(i)}
                onChange={(e) =>
                  select(e.target.checked ? [...approved, i] : approved.filter((x) => x !== i))
                }
              />
              {item.label}
            </label>
            <p className="quote">{item.text}</p>
          </div>
        ))}
      </div>
      <div className="actions">
        <button className="btn" onClick={cancel}>
          返回
        </button>
        <button
          className="btn primary"
          disabled={!selected.length}
          onClick={() =>
            prepare({
              prompt:
                '只根据所选材料整理可核实的事实和待补信息。若附有审稿意见，请逐项对照，区分已记录的结果、正文表述和仍需补做的实验。材料不足时明确说明，不推断已完成修改。',
              materials: selected,
              isolated: true,
            })
          }
        >
          带入 Vell
        </button>
      </div>
    </Dialog>
  )
}
