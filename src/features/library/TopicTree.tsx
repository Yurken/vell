import { TopicEditor } from './TopicEditor'
import { useState, useRef, useEffect } from 'react'
import { ChevronRight, ChevronDown, Folder, FolderTree, FolderPlus, Pencil, Plus } from 'lucide-react'
import { TaskPanel, IconButton } from '../../shared/ui'
import type { EditProject, Project } from '../../shared/model'
import { unfiled, type Topic, type TopicIndex } from './topics'
import { Pager } from './Pager'
import { firstPage, matchingTopics, pageOf, perPage } from './pagination'

type Props = { index: TopicIndex; edit: EditProject; close: () => void }

export function TopicTree({ index, edit, close, project }: Props & { project: Project }) {
  const [form, setForm] = useState<{ topic?: Topic; parent?: string }>()
  const collapsed = new Set(project.libraryCollapsed)
  const current = project.libraryTopic
  const [query, search] = useState('')
  const [first, setFirst] = useState(current)
  const filtered = matchingTopics(index.rows, collapsed, query)
  const { visible, page } = pageOf(filtered, first, (r) => r.topic.id)
  const searching = !!query.trim()
  const tree = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const host = tree.current
    if (!host) return
    const selected = host.querySelector<HTMLElement>('[data-selected="true"]')
    host.scrollTop =
      selected && !query
        ? Math.max(
            0,
            selected.getBoundingClientRect().top -
              host.getBoundingClientRect().top +
              host.scrollTop -
              host.clientHeight / 3,
          )
        : 0
  }, [page, query, form, first])
  function choose(topic?: string) {
    edit((p) => {
      p.libraryTopic = topic
      firstPage(p)
      if (topic && searching) {
        const ancestors = index.byTopic.get(topic)?.ancestors ?? []
        p.libraryCollapsed = p.libraryCollapsed?.filter((id) => !ancestors.includes(id))
      }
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
        onSaved={(id) => {
          search('')
          setFirst(id)
          setForm(undefined)
        }}
      />
    )
  return (
    <TaskPanel placement="top" title="文献主题" onClose={close}>
      {(index.rows.length > perPage || query) && (
        <input
          className="field"
          type="search"
          aria-label="搜索主题"
          placeholder="搜索主题或路径"
          value={query}
          onChange={(e) => {
            setFirst(undefined)
            search(e.currentTarget.value)
          }}
        />
      )}
      <Pager name="主题" page={page} count={filtered.length} jump={(n) => setFirst(filtered[n].topic.id)} />
      <div ref={tree} className="lib-tree" aria-label="主题列表" key={page}>
        {!searching && (
          <>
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
          </>
        )}
        {searching && !filtered.length && <span className="muted">未找到主题</span>}
        {visible.map(({ topic, hasChildren, depth, path, entries }) => {
          const id = topic.id,
            folded = collapsed.has(id)
          return (
            <div
              key={id}
              className="lib-branch row"
              style={{ paddingLeft: searching ? 0 : Math.min(depth, 7) * 16 }}
              data-current={id === current}
              data-selected={id === first}
            >
              {hasChildren && !searching ? (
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
                <span className="fill cut">{searching ? path : topic.name}</span>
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
    </TaskPanel>
  )
}
