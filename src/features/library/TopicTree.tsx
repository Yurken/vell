import { useState } from 'react'
import { ChevronRight, ChevronDown, Folder, FolderTree, FolderPlus, Pencil, Plus, Trash2 } from 'lucide-react'
import { Dialog, IconButton } from '../../shared/ui'
import type { EditProject, Project } from '../../shared/model'
import { removeTopic, saveTopic, unfiled, type Topic, type TopicIndex } from './topics'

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

export function TopicTree({ index, edit, close, project }: Props & { project: Project }) {
  const [form, setForm] = useState<{ topic?: Topic; parent?: string }>()
  const collapsed = new Set(project.libraryCollapsed)
  const current = project.libraryTopic
  function choose(topic?: string) {
    edit((p) => {
      p.libraryTopic = topic
    })
    close()
  }
  if (form)
    return (
      <TopicEditor
        {...form}
        index={index}
        edit={edit}
        close={() => setForm(undefined)}
        onSaved={() => setForm(undefined)}
      />
    )
  return (
    <Dialog title="文献主题" onClose={close}>
      <div className="lib-tree" aria-label="主题列表">
        <button
          className="lib-branch row"
          aria-pressed={!current}
          aria-label="全部主题"
          onClick={() => choose()}
        >
          <FolderTree /> <span className="fill">全部主题</span>
          <span className="muted">{index.total}</span>
        </button>
        <button
          className="lib-branch row"
          aria-pressed={current === unfiled}
          aria-label="未归类"
          onClick={() => choose(unfiled)}
        >
          <Folder /> <span className="fill">未归类</span>
          <span className="muted">{index.unassigned.size}</span>
        </button>
        {index.rows.map(({ topic, ancestors, hasChildren, depth, path, entries }) => {
          const id = topic.id,
            folded = collapsed.has(id)
          if (ancestors.some((a) => collapsed.has(a))) return null
          return (
            <div
              key={id}
              className="lib-branch row"
              style={{ paddingLeft: Math.min(depth, 7) * 16 }}
              data-current={id === current}
            >
              {hasChildren ? (
                <IconButton
                  label={(folded ? '展开' : '收起') + ' · ' + path}
                  aria-expanded={!folded}
                  onClick={() => {
                    edit((p) => {
                      if (folded) collapsed.delete(id)
                      else collapsed.add(id)
                      p.libraryCollapsed = [...collapsed]
                    })
                  }}
                >
                  {folded ? <ChevronRight /> : <ChevronDown />}
                </IconButton>
              ) : (
                <Folder className="lib-leaf" />
              )}
              <button
                className="fill row"
                title={path}
                aria-pressed={id === current}
                aria-label={path}
                onClick={() => choose(id)}
              >
                <span className="fill cut">{topic.name}</span>
                <span className="muted">{entries.size}</span>
              </button>
              <IconButton label={'新建子主题 · ' + path} onClick={() => setForm({ parent: id })}>
                <Plus />
              </IconButton>
              <IconButton label={'编辑主题 · ' + path} onClick={() => setForm({ topic })}>
                <Pencil />
              </IconButton>
            </div>
          )
        })}
      </div>
      <div className="row">
        <button className="btn" onClick={() => setForm({})}>
          <FolderPlus /> 新建主题
        </button>
        <div className="fill" />
        <button className="btn primary" onClick={close}>
          完成
        </button>
      </div>
    </Dialog>
  )
}
