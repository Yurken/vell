import { useMemo, useState } from 'react'
import type { EditProject, Note, Project, Source } from '../../shared/model'
import { CancelEdit, TaskPanel } from '../../shared/ui'
import { noteTitle } from '../notes/markdown'
import type { Hit } from '../workspace/shared'
import { appendMindNode, createMindMap, orderedMindNodes } from './maps'
import { shortTopic } from './references'

type Props = {
  project: Project
  edit: EditProject
  onClose: () => void
  onAdded: (hit: Hit) => void
} & ({ note: Note; source?: never } | { note?: never; source: Source })

export function AddToMindMap({ project, edit, source: selection, note, onAdded, onClose }: Props) {
  const source = note ? note.source : selection
  const paper = source && project.papers.find((item) => item.id === source.paperId)
  const maps = project.mindMaps ?? []
  const active = maps.find((m) => m.id === project.mindMapId) ?? maps[0]
  const [mapId, setMapId] = useState(active?.id ?? '')
  const [parent, setParent] = useState(
    () => active?.nodes.find((n) => n.id === project.mindNodeId)?.id ?? active?.nodes[0].id ?? '',
  )
  const [name, setName] = useState(() => shortTopic(paper?.title || project.name))
  const [topic, setTopic] = useState(() =>
    note
      ? shortTopic(noteTitle(note)) || '未命名笔记'
      : shortTopic(selection.quote) || '第 ' + selection.page + ' 页框选',
  )
  const [stale, setStale] = useState(false)
  const map = maps.find((m) => m.id === mapId)
  const options = useMemo(() => (map ? Array.from(orderedMindNodes(map)) : []), [map])
  const missing = mapId && !options.some(({ node }) => node.id === parent)
  const disabled = !!missing || stale || !topic.trim() || (!mapId && !name.trim())
  function submit() {
    if (disabled) return
    let hit: Hit | undefined
    edit((p) => {
      if (note && !p.notes.some((n) => n.id === note.id)) return
      const target = mapId ? p.mindMaps?.find((m) => m.id === mapId) : createMindMap(name.trim())
      if (!target || (mapId && !target.nodes.some((n) => n.id === parent))) return
      const node = appendMindNode(target, mapId ? parent : target.nodes[0].id, {
        topic: topic.trim(),
        ...(source && { source: structuredClone(source) }),
        ...(note && { noteId: note.id }),
      })
      if (!mapId) (p.mindMaps ??= []).unshift(target)
      p.mindMapId = target.id
      p.mindNodeId = node.id
      hit = {
        tab: 'mindmap',
        category: '思维导图',
        title: node.topic,
        mindMapId: target.id,
        mindNodeId: node.id,
      }
    })
    if (hit) onAdded(hit)
    else setStale(true)
  }
  return (
    <TaskPanel title="加入思维导图" onClose={onClose} draft={{ name, topic }}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="row muted" title={source?.quote}>
          <span className="cut fill">{note ? '笔记 · ' + noteTitle(note) : paper?.title}</span>
          {source && <span>第 {source.page} 页</span>}
        </div>
        {(maps.length > 0 || mapId) && (
          <label>
            目标导图
            <select
              className="field"
              value={mapId}
              onChange={(e) => {
                const id = e.target.value
                setMapId(id)
                setParent(maps.find((m) => m.id === id)?.nodes[0].id ?? '')
              }}
            >
              {mapId && !map && (
                <option value={mapId} disabled>
                  已移除
                </option>
              )}
              {maps.map((m) => (
                <option key={m.id} value={m.id}>
                  {shortTopic(m.nodes[0].topic) || '未命名导图'}
                </option>
              ))}
              <option value="">新建思维导图</option>
            </select>
          </label>
        )}
        {map && (
          <label>
            父节点
            <select className="field" value={parent} onChange={(e) => setParent(e.target.value)}>
              {missing && (
                <option value={parent} disabled>
                  已移除
                </option>
              )}
              {options.map(({ node, depth }) => (
                <option key={node.id} value={node.id}>
                  {'　'.repeat(Math.min(depth, 8)) + (shortTopic(node.topic) || '未命名节点')}
                </option>
              ))}
            </select>
          </label>
        )}
        {!mapId && (
          <label>
            导图名称
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
        )}
        <label>
          节点标题
          <input className="field" data-focus value={topic} onChange={(e) => setTopic(e.target.value)} />
        </label>
        {stale && <span role="alert">导图或笔记已变更，请关闭后重试。</span>}
        <div className="actions">
          <CancelEdit />
          <button className="btn primary" disabled={disabled} type="submit">
            加入并查看
          </button>
        </div>
      </form>
    </TaskPanel>
  )
}
