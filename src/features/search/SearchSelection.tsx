import { ChevronDown, ChevronRight, ChevronUp, X } from 'lucide-react'
import type { Project } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { duplicateRunNames } from '../experiments/runNames'
import type { Passage } from './corpus'
import { useSearchSelection } from './useSearchSelection'

type Props = { project: Project; picked: Passage[]; select: (items: Passage[]) => void }

export function SearchSelection({ project, picked, select }: Props) {
  const { items, trigger, list, open, move, remove, close } = useSearchSelection(picked, select)
  function label({ hit, material }: Passage) {
    const name = hit.runId && duplicateRunNames(project.runs).get(hit.runId)
    if (name) return '实验 · ' + name
    if (
      hit.noteId &&
      material.label.startsWith('笔记 · ') &&
      material.text.startsWith(material.label.slice(5))
    )
      return '笔记'
    return material.label
  }
  return (
    <>
      <button
        className="link fill search-selection"
        ref={trigger}
        aria-haspopup="dialog"
        title={picked.map((item) => (item.hit.noteId ? item.material.label : label(item))).join('\n')}
        onClick={open}
      >
        已选 {picked.length} 段资料 <ChevronRight aria-hidden />
      </button>
      {items && (
        <Dialog title="已选资料" onClose={() => close(false)}>
          <ol className="scroller results search-picked" ref={list}>
            {items.map((item, i) => (
              <li key={item.id}>
                <div className="row">
                  <span className="muted fill cut" title={label(item)}>
                    {i + 1} · {label(item)}
                  </span>
                  <IconButton
                    data-move="up"
                    label={'上移第 ' + (i + 1) + ' 段'}
                    disabled={!i}
                    onClick={() => move(i, -1)}
                  >
                    <ChevronUp />
                  </IconButton>
                  <IconButton
                    data-move="down"
                    label={'下移第 ' + (i + 1) + ' 段'}
                    disabled={i === items.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ChevronDown />
                  </IconButton>
                  <IconButton
                    data-move="remove"
                    label={'移出第 ' + (i + 1) + ' 段'}
                    onClick={() => remove(i)}
                  >
                    <X />
                  </IconButton>
                </div>
                <p>{item.material.text}</p>
              </li>
            ))}
          </ol>
          {!items.length && (
            <span className="muted" role="status">
              未选择资料
            </span>
          )}
          <div className="actions">
            <button className="btn" onClick={() => close(false)}>
              取消
            </button>
            <button className="btn primary" onClick={() => close(true)}>
              确认选择
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
