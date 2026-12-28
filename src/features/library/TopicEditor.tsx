import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Dialog, IconButton } from '../../shared/ui'
import type { EditProject } from '../../shared/model'
import { removeTopic, saveTopic, type Topic, type TopicIndex } from './topics'
type Props = { index: TopicIndex; edit: EditProject; close: () => void }
export function TopicEditor({
  index,
  edit,
  topic,
  parent,
  close,
  onSaved,
}: Props & {
  topic?: Topic
  parent?: string
  onSaved: (id: string) => void
}) {
  const [name, setName] = useState(topic?.name ?? '')
  const [parentId, setParent] = useState(topic?.parentId ?? parent ?? '')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const available = index.rows.filter(
    (row) => !topic || (row.topic.id !== topic.id && !row.ancestors.includes(topic.id)),
  )
  function save() {
    let result: { id?: string; error?: string } = {}
    edit((p) => {
      result = saveTopic(p, name, parentId || undefined, topic?.id)
    })
    if (result.id) onSaved(result.id)
    else setError(result.error ?? '保存失败。')
  }
  if (deleting && topic) {
    const children = index.rows.filter((r) => r.ancestors.includes(topic.id)).length
    return (
      <Dialog title="删除主题？" onClose={() => setDeleting(false)}>
        <p>
          将删除“{topic.name}”{children ? '和下级 ' + children + ' 个主题' : ''}，保留文献、标签和笔记。
        </p>
        <div className="actions">
          <button className="btn" onClick={() => setDeleting(false)}>
            取消
          </button>
          <button
            className="btn red"
            onClick={() => {
              edit((p) => removeTopic(p, topic.id))
              close()
            }}
          >
            确认删除
          </button>
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog title={topic ? '编辑主题' : '新建主题'} onClose={close}>
      <label>
        主题名称
        <input
          className="field"
          data-focus
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && name.trim()) save()
          }}
        />
      </label>
      <label>
        上级主题
        <select
          className="field"
          value={parentId}
          onChange={(e) => {
            setParent(e.target.value)
            setError('')
          }}
        >
          <option value="">无</option>
          {available.map((row) => (
            <option key={row.topic.id} value={row.topic.id}>
              {row.path}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <div className="red" role="alert">
          {error}
        </div>
      )}
      <div className="row">
        {topic && (
          <IconButton label="删除主题" onClick={() => setDeleting(true)}>
            <Trash2 />
          </IconButton>
        )}
        <div className="fill" />
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={!name.trim()} onClick={save}>
          保存主题
        </button>
      </div>
    </Dialog>
  )
}
