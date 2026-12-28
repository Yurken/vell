import { useState } from 'react'
import type { Block, Draft, Prepare } from '../../shared/model'
import { contextOptions, passageRequest, prompts, type Action, type PassageRange } from './passage'

type Props = {
  draft: Draft
  block: Block
  selection?: PassageRange
  prepare: Prepare
  onClose: () => void
}

export function PassageControls({ draft, block, selection, prepare, onClose }: Props) {
  const [included, setIncluded] = useState<string[]>([])
  const options = contextOptions(draft, block, selection)
  const excerpt = selection ? block.text.slice(selection.start, selection.end) : block.text
  function request(action: Action) {
    prepare(
      passageRequest(
        draft,
        block,
        selection,
        action,
        options.filter((option) => included.includes(option.label)),
      ),
    )
    onClose()
  }
  return (
    <>
      <strong>{selection ? '所选文字' : '当前段落'}</strong>
      <p className="quote">{excerpt || '空白段落'}</p>
      {options.length > 0 && (
        <div className="stack">
          <div className="row wrap">
            <span className="muted">附加上下文</span>
            {options.map((item) => (
              <label key={item.label} className="row">
                <input
                  type="checkbox"
                  checked={included.includes(item.label)}
                  onChange={(e) =>
                    setIncluded(
                      e.target.checked
                        ? [...included, item.label]
                        : included.filter((label) => label !== item.label),
                    )
                  }
                />
                {item.label}
              </label>
            ))}
          </div>
          {options
            .filter((item) => included.includes(item.label))
            .map((item) => (
              <div key={item.label}>
                <div className="muted">{item.label}</div>
                <p className="quote">{item.text}</p>
              </div>
            ))}
        </div>
      )}
      <div className="row wrap">
        {(Object.keys(prompts) as Action[]).map((action) => (
          <button className="btn" key={action} disabled={!excerpt.trim()} onClick={() => request(action)}>
            {action}
          </button>
        ))}
      </div>
    </>
  )
}
