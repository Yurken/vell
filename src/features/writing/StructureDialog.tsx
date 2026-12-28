import { useState } from 'react'
import { ArrowUp, ArrowDown, BetweenHorizontalStart, Heading, Merge, Trash2, Pilcrow } from 'lucide-react'
import type { Draft, Block } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import type { DraftEditing } from './useDraftEditing'
import type { StructureAction } from './structure'

export function StructureDialog({
  draft,
  block,
  act,
  close,
  remove,
}: {
  draft: Draft
  block: Block
  act: DraftEditing['act']
  close: () => void
  remove: () => void
}) {
  const [error, warn] = useState<string>()
  const i = draft.blocks.indexOf(block)
  const at = draft.cursor?.blockId === block.id ? draft.cursor.offset : block.text.length
  const modifier = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'
  const options: [StructureAction, string, typeof ArrowUp, boolean, string?][] = [
    ['split', '在光标处拆分', BetweenHorizontalStart, false, modifier + ' + Enter'],
    ['merge', '并入上一段', Merge, i === 0 || !!block.section],
    ['up', '上移段落', ArrowUp, i === 0, 'Alt + Shift + ↑'],
    ['down', '下移段落', ArrowDown, i === draft.blocks.length - 1, 'Alt + Shift + ↓'],
    ['heading', block.section ? '转为正文' : '转为章节标题', block.section ? Pilcrow : Heading, false],
  ]
  return (
    <Dialog title="段落操作" onClose={close}>
      <div className="quote">{block.text || '空白段落'}</div>
      {error && (
        <span role="alert" className="red">
          {error}
        </span>
      )}
      <div>
        {options.map(([key, label, Icon, disabled, hint]) => (
          <button
            className="list-row row"
            key={key}
            disabled={disabled}
            onClick={() => {
              const message = act(block.id, key, at)
              if (message) warn(message)
              else close()
            }}
          >
            <Icon />
            <span className="fill">{label}</span>
            {hint && <kbd>{hint}</kbd>}
          </button>
        ))}
        {draft.blocks.length > 1 && (
          <button
            className="list-row row red"
            onClick={() => {
              close()
              remove()
            }}
          >
            <Trash2 />
            删除段落
          </button>
        )}
      </div>
    </Dialog>
  )
}
