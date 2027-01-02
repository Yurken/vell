import { useState } from 'react'
import { FolderPlus } from 'lucide-react'
import { TaskPanel, IconButton } from '../../shared/ui'
import type { Entry } from './records'
import { organize } from './organization'
import { tagsOf, type LibraryProps } from './shared'
import { TopicEditor } from './TopicEditor'
import type { TopicIndex } from './topics'
import { Pager } from './Pager'
import { pageOf } from './pagination'

type Props = Pick<LibraryProps, 'edit' | 'notify'> & {
  close: () => void
  index: TopicIndex
  items: Entry[]
  selected: Set<string>
  topic?: string
}

export function BatchDialog({ items, index, selected, edit, notify, close, topic }: Props) {
  const [ids, setIds] = useState(
    () => new Set(items.filter((item) => selected.has(item.id)).map((item) => item.id)),
  )
  const [topicId, setTopicId] = useState('')
  const [first, setFirst] = useState<string>()
  const { visible, page } = pageOf(items, first, (t) => t.id)
  const [newTopic, setNewTopic] = useState(false)
  const [detach, setDetach] = useState(false)
  const [tags, setTags] = useState('')
  const [remove, setRemove] = useState(false)
  const all = ids.size === items.length
  const folder = index.byTopic.get(topicId)
  const action = !!folder || !!tagsOf(tags).length
  function toggle(id: string) {
    const next = new Set(ids)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setIds(next)
  }
  function save() {
    let changed = 0
    edit((p) => {
      if (folder) changed += organize(p, ids, { type: detach ? 'detach' : 'attach', topicId })
      if (tags.trim()) changed += organize(p, ids, { type: remove ? 'remove' : 'add', tags })
    })
    notify(changed ? '已更新文献' : '所选文献没有变化')
    close()
  }
  if (newTopic)
    return (
      <TopicEditor
        index={index}
        edit={edit}
        parent={topic && index.byTopic.get(topic)?.topic.id}
        onSaved={(id) => {
          setNewTopic(false)
          setTopicId(id)
          setDetach(false)
        }}
        close={() => setNewTopic(false)}
      />
    )
  return (
    <TaskPanel placement="top" title="批量整理" onClose={close}>
      <div className="row">
        <span className="muted fill">
          已选 {ids.size} / {items.length} 篇
        </span>
        <button className="ghost" onClick={() => setIds(new Set(all ? [] : items.map((item) => item.id)))}>
          {all ? '取消全选' : '全选当前结果'}
        </button>
      </div>
      <Pager name="批量整理" page={page} count={items.length} jump={(n) => setFirst(items[n].id)} />
      <div className="lib-batch-list" key={page}>
        {visible.map((item) => (
          <label className="list-row" key={item.id}>
            <input type="checkbox" checked={ids.has(item.id)} onChange={() => toggle(item.id)} />
            <span className="fill cut" title={item.title}>
              {item.title}
            </span>
            <span className="muted">{item.year}</span>
          </label>
        ))}
      </div>
      <div className="lib-batch-action row">
        <select
          className="field"
          aria-label="主题操作"
          value={detach ? 'detach' : 'attach'}
          onChange={(e) => setDetach(e.target.value === 'detach')}
        >
          <option value="attach">加入主题</option>
          <option value="detach">移出主题</option>
        </select>
        <select
          className="field fill"
          aria-label="目标主题"
          value={topicId}
          onChange={(e) => setTopicId(e.target.value)}
        >
          <option value="">不更改</option>
          {index.rows.map(({ topic: t, path }) => (
            <option key={t.id} value={t.id}>
              {path}
            </option>
          ))}
        </select>
        <IconButton label="新建主题" onClick={() => setNewTopic(true)}>
          <FolderPlus />
        </IconButton>
      </div>
      <div className="lib-batch-action row">
        <select
          className="field"
          aria-label="标签操作"
          value={remove ? 'remove' : 'add'}
          onChange={(e) => setRemove(e.target.value === 'remove')}
        >
          <option value="add">添加标签</option>
          <option value="remove">移除标签</option>
        </select>
        <input
          className="field fill"
          value={tags}
          placeholder="以逗号分隔"
          aria-label="批量标签"
          onChange={(e) => setTags(e.target.value)}
        />
      </div>
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={!ids.size || !action} onClick={save}>
          应用更改
        </button>
      </div>
    </TaskPanel>
  )
}
