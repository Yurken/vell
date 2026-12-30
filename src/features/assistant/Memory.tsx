import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { uid, type AssistantMemory, type EditProject } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import type { Material } from './shared'

type EditorProps = {
  edit: EditProject
  memory?: AssistantMemory
  initial?: string
  onClose: () => void
  onChange?: (id: string) => void
}

export function MemoryEditor({ edit, memory, initial, onClose, onChange }: EditorProps) {
  const [text, setText] = useState(memory?.text ?? initial ?? '')
  function save() {
    const value = text.trim()
    if (!value) return
    const id = memory?.id ?? uid()
    edit((p) => {
      const memories = (p.assistantMemories ??= [])
      const index = memories.findIndex((item) => item.id === id)
      const entry = { id, text: value, updated: Date.now() }
      if (index < 0) memories.push(entry)
      else memories[index] = entry
    })
    onChange?.(id)
    onClose()
  }
  return (
    <Dialog title={memory ? '编辑项目记忆' : '存为项目记忆'} onClose={onClose}>
      <textarea
        className="field"
        rows={7}
        data-focus
        aria-label="记忆内容"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <p className="hint">保留在当前项目中。每次使用前需在「本次资料」里勾选。</p>
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button className="btn primary" disabled={!text.trim()} onClick={save}>
          保存记忆
        </button>
      </div>
    </Dialog>
  )
}

type Props = {
  items: AssistantMemory[]
  edit: EditProject
  selected: Material[]
  toggle: (item: Material) => void
  invalidate: (id: string) => void
}

export function MemoryList({ items, edit, selected, toggle, invalidate }: Props) {
  const [draft, setDraft] = useState<{ memory?: AssistantMemory }>()
  const [deleting, setDeleting] = useState<AssistantMemory>()
  const [query, setQuery] = useState('')
  const close = () => setDeleting(undefined)
  function remove() {
    if (!deleting) return
    edit((p) => {
      p.assistantMemories = p.assistantMemories?.filter((m) => m.id !== deleting.id)
    })
    invalidate(deleting.id)
    close()
  }
  const visible = items
    .map((memory, i) => ({ memory, label: '项目记忆 · ' + (i + 1) }))
    .filter(({ memory }) => memory.text.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      <div className="row">
        <input
          type="search"
          className="field fill"
          aria-label="搜索项目记忆"
          placeholder="搜索项目记忆"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="btn" onClick={() => setDraft({})}>
          <Plus />
          新增记忆
        </button>
      </div>
      <div className="scroller results">
        {!visible.length && <p className="muted">{items.length ? '没有匹配的记忆' : '此项目尚未保存记忆'}</p>}
        {visible.map(({ memory, label }) => (
          <div className="list-row material-option" key={memory.id}>
            <label className="row fill">
              <input
                type="checkbox"
                aria-label={label}
                checked={selected.some((item) => item.memoryId === memory.id)}
                onChange={() =>
                  toggle({ id: 'memory-' + memory.id, memoryId: memory.id, label, text: memory.text })
                }
              />
              <span className="fill memory-content">{memory.text}</span>
            </label>
            <IconButton label={'编辑 ' + label} onClick={() => setDraft({ memory })}>
              <Pencil />
            </IconButton>
            <IconButton label={'删除 ' + label} onClick={() => setDeleting(memory)}>
              <Trash2 />
            </IconButton>
          </div>
        ))}
      </div>
      {draft && (
        <MemoryEditor
          edit={edit}
          memory={draft.memory}
          onChange={(id) => {
            invalidate(id)
            setQuery('')
          }}
          onClose={() => setDraft(undefined)}
        />
      )}
      {deleting && (
        <Dialog title="删除这条记忆？" onClose={close}>
          <p className="quote">{deleting.text}</p>
          <p className="hint">
            <strong>删除后会从本次资料中一并移除。</strong>已保存的任务记录不会变更。
          </p>
          <div className="actions">
            <button className="btn" data-focus onClick={close}>
              取消
            </button>
            <button className="btn red" onClick={remove}>
              确认删除
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
