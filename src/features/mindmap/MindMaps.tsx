import { useState, useSyncExternalStore } from 'react'
import {
  BetweenHorizontalStart,
  ChevronDown,
  ChevronUp,
  CornerDownRight,
  Download,
  FileText,
  Image,
  Maximize,
  Minus,
  NotebookPen,
  Palette,
  Paperclip,
  Paintbrush,
  Workflow,
  SlidersHorizontal,
  Presentation as Projector,
  Pencil,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { download } from '../../shared/files'
import type { EditProject, MindMap, Project, Source } from '../../shared/model'
import { ToolbarIcon, ToolbarText } from '../../shared/ToolbarButton'
import { CancelEdit, Cite, Dialog, TaskPanel } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import { appendMindNode, createMindMap, readingTopics } from './maps'
import { shortTopic } from './references'
import { exportMindMarkdown, exportMindPng } from './export'
import { LiveMindMap } from './LiveMindMap'
import { currentMindDrawing, subscribeMindDrawing } from './mindDrawing'
import { MiniMap } from './MiniMap'
import { StylePicker } from './StylePicker'
import { appearanceOf, defaultAppearance, layoutNames, presets } from './styles'
import { removeSelected, useCanvas } from './useCanvas'
import { NodeContent } from './NodeContent'
import { NodeFormat } from './NodeFormat'
import { Presentation } from './PresentationView'
import { SheetPanel, BranchPanel } from './Inspector'
import 'mind-elixir/style.css'
import './mindmap.css'

type Props = {
  project: Project
  edit: EditProject
  openSource: (source: Source) => void
  pick: (hit: Hit) => void
  notify: (text: string) => void
}

function NewMap({ onCreate, cancel }: { onCreate: (map: MindMap) => void; cancel?: boolean }) {
  const [name, setName] = useState('')
  const [reading, setReading] = useState(false)
  const [appearance, setAppearance] = useState(defaultAppearance)
  return (
    <form
      className="mm-create stack"
      onSubmit={(e) => {
        e.preventDefault()
        const map = createMindMap(name.trim() || (reading ? '论文精读' : '中心主题'))
        if (reading) {
          readingTopics.forEach((topic, index) => {
            const node = appendMindNode(map, map.nodes[0].id, { topic })
            node.direction = index < readingTopics.length / 2 ? 0 : 1
          })
        }
        onCreate({ ...map, ...appearance })
      }}
    >
      <label>
        导图名称
        <input
          className="field"
          data-focus
          value={name}
          placeholder={reading ? '论文精读' : '中心主题'}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="mm-choices" role="group" aria-label="导图模板">
        {['空白导图', '论文精读'].map((text, index) => (
          <button
            key={text}
            type="button"
            aria-pressed={reading === !!index}
            onClick={() => setReading(!!index)}
          >
            <MiniMap value={appearance} rootOnly={!index} template />
            {text}
          </button>
        ))}
      </div>
      <p className={reading ? 'muted' : 'hint'}>
        {reading ? readingTopics.join('、') : '可从文献选区或笔记添加节点，并保留出处。'}
      </p>
      <details className="mm-create-styles">
        <summary>
          <Palette /> 风格与布局
          <span className="muted">
            {presets[appearance.style].name} · {layoutNames[appearance.layout]}
          </span>
          <ChevronDown />
        </summary>
        <StylePicker value={appearance} onChange={setAppearance} />
      </details>
      <div className="actions">
        {cancel && <CancelEdit />}
        <button type="submit" className="btn primary">
          <Plus />
          新建导图
        </button>
      </div>
    </form>
  )
}

export default function MindMaps(props: Props) {
  const session = useSyncExternalStore(subscribeMindDrawing, currentMindDrawing)
  const playing = session?.projectId === props.project.id
  return (
    <>
      {playing && <LiveMindMap key={session.target.id} session={session} notify={props.notify} />}
      <div hidden={playing} className="mm-workspace">
        <MapEditor {...props} />
      </div>
    </>
  )
}

function MapEditor(props: Props) {
  const { project, edit, pick } = props
  const [creating, setCreating] = useState(false)
  const maps = project.mindMaps ?? []
  const map = maps.find((item) => item.id === project.mindMapId) ?? maps[0]
  function open(target: MindMap) {
    pick({
      tab: 'mindmap',
      title: target.nodes[0].topic,
      category: '思维导图',
      mindMapId: target.id,
      mindNodeId: target.nodes[0].id,
    })
  }
  function create(target: MindMap) {
    setCreating(false)
    edit((p) => {
      p.mindMaps = [target, ...(p.mindMaps ?? [])]
    })
    open(target)
  }
  if (!map)
    return (
      <div className="mm-start scroller">
        <div>
          <h1>思维导图</h1>
          <NewMap onCreate={create} />
        </div>
      </div>
    )
  return (
    <>
      <Board key={map.id} {...props} map={map} open={open} create={() => setCreating(true)} />
      {creating && (
        <TaskPanel title="新建思维导图" onClose={() => setCreating(false)} compact>
          <NewMap onCreate={create} cancel />
        </TaskPanel>
      )}
    </>
  )
}

const panels = {
  presets: '风格与布局',
  sheet: '画布设置',
  format: '节点样式',
  content: '节点内容',
  branch: '分支与关联',
}
type Panel = keyof typeof panels

function Board({
  map,
  project,
  edit,
  pick,
  notify,
  openSource,
  open,
  create,
}: Props & {
  map: MindMap
  open: (map: MindMap) => void
  create: () => void
}) {
  const [panel, setPanel] = useState<Panel>()
  const { host, mind, history, zoom, failed, setAppearance, setNode, setOptions, addFloating, jump } =
    useCanvas(map, project.mindNodeId, edit)
  const [dialog, show] = useState<'delete' | 'export' | 'present'>()
  const [busy, setBusy] = useState(false)
  const close = () => show(undefined)
  const maps = project.mindMaps ?? []
  const root = map.nodes[0]
  const node = map.nodes.find((item) => item.id === project.mindNodeId)
  const note = node?.noteId && project.notes.find((item) => item.id === node.noteId)
  const branch = node?.parentId && map.nodes.some((item) => item.parentId === node.id)
  const collapsed = mind?.currentNode?.nodeObj.expanded === false
  const selected = !!node && !!mind
  const choose = () => mind?.container.focus({ preventScroll: true })
  function closeStyles() {
    setPanel(undefined)
    choose()
  }
  function toggle(name: Panel) {
    if (panel === name) closeStyles()
    else setPanel(name)
  }
  function remove() {
    edit((p) => {
      p.mindMaps = p.mindMaps?.filter((m) => m.id !== map.id)
      const next = p.mindMaps?.[0]
      p.mindMapId = next?.id
      p.mindNodeId = next?.nodes[0].id
    })
  }
  async function png() {
    if (!mind || busy) return
    setBusy(true)
    try {
      await exportMindPng(mind)
      close()
    } catch (error) {
      notify(typeof error === 'string' ? error : '导图图片导出失败，请重试。')
      close()
    } finally {
      setBusy(false)
    }
  }
  return (
    <section
      className="mm-board"
      aria-label="思维导图"
      onKeyDownCapture={(e) => {
        if (!panel || dialog || e.nativeEvent.isComposing || e.key !== 'Escape') return
        if (
          e.target instanceof HTMLElement &&
          e.target.closest('input, textarea, select, [contenteditable],dialog')
        )
          return
        e.stopPropagation()
        closeStyles()
      }}
    >
      <div className="mm-bar row">
        <select
          value={map.id}
          aria-label="切换导图"
          onChange={(e) => {
            const next = maps.find((item) => item.id === e.target.value)
            if (next) open(next)
          }}
        >
          {maps.map((item) => (
            <option key={item.id} value={item.id}>
              {shortTopic(item.nodes[0].topic)}
            </option>
          ))}
        </select>
        <ToolbarIcon label="新建导图" onClick={create}>
          <Plus />
        </ToolbarIcon>
        <span className="vr" />
        <ToolbarIcon
          label="撤销"
          disabled={!history.undo}
          onClick={() => {
            mind?.undo()
            choose()
          }}
        >
          <Undo2 />
        </ToolbarIcon>
        <ToolbarIcon
          label="重做"
          disabled={!history.redo}
          onClick={() => {
            mind?.redo()
            choose()
          }}
        >
          <Redo2 />
        </ToolbarIcon>
        <span className="vr" />
        <ToolbarText
          className="ghost"
          aria-label="添加子节点"
          title="添加子节点"
          aria-keyshortcuts="Tab"
          disabled={!selected}
          onClick={() => mind?.addChild()}
        >
          <CornerDownRight />
          <span>子节点</span>
        </ToolbarText>
        <ToolbarText
          className="ghost"
          aria-label="添加同级节点"
          title="添加同级节点"
          aria-keyshortcuts="Enter"
          disabled={!selected || !node?.parentId}
          onClick={() => mind?.insertSibling('after')}
        >
          <BetweenHorizontalStart />
          <span>同级节点</span>
        </ToolbarText>
        <ToolbarIcon
          label="编辑节点"
          aria-keyshortcuts="F2"
          disabled={!selected}
          onClick={() => mind?.beginEdit()}
        >
          <Pencil />
        </ToolbarIcon>
        <ToolbarIcon
          label={collapsed ? '展开分支' : '折叠分支'}
          disabled={!selected || !branch}
          onClick={() => {
            if (mind?.currentNode) mind.expandNode(mind.currentNode)
            choose()
          }}
        >
          {collapsed ? <ChevronDown /> : <ChevronUp />}
        </ToolbarIcon>
        <ToolbarIcon
          label="删除节点"
          title="删除节点和下级分支"
          aria-keyshortcuts="Delete Backspace"
          disabled={!selected || !node?.parentId}
          onClick={() => {
            if (mind) removeSelected(mind)
            choose()
          }}
        >
          <X />
        </ToolbarIcon>
        <span className="vr mm-before-inspect" />
        <ToolbarIcon
          label="节点样式"
          disabled={!selected}
          aria-expanded={panel === 'format'}
          onClick={() => toggle('format')}
        >
          <Paintbrush />
        </ToolbarIcon>
        <ToolbarIcon
          label="节点内容"
          disabled={!selected}
          aria-expanded={panel === 'content'}
          onClick={() => toggle('content')}
        >
          <Paperclip />
        </ToolbarIcon>
        <ToolbarIcon
          label="分支与关联"
          disabled={!selected}
          aria-expanded={panel === 'branch'}
          onClick={() => toggle('branch')}
        >
          <Workflow />
        </ToolbarIcon>
        <span className="fill" />
        <ToolbarIcon
          className="mm-style-toggle"
          label="导图风格"
          aria-expanded={panel === 'presets'}
          disabled={!mind}
          onClick={() => toggle('presets')}
        >
          <Palette />
        </ToolbarIcon>
        <ToolbarIcon
          label="画布设置"
          aria-expanded={panel === 'sheet'}
          disabled={!mind}
          onClick={() => toggle('sheet')}
        >
          <SlidersHorizontal />
        </ToolbarIcon>
        <ToolbarIcon label="演示导图" onClick={() => show('present')}>
          <Projector />
        </ToolbarIcon>
        <ToolbarIcon label="导出导图" onClick={() => show('export')}>
          <Download />
        </ToolbarIcon>
        <ToolbarIcon label="删除导图" onClick={() => show('delete')}>
          <Trash2 />
        </ToolbarIcon>
      </div>
      <div className="mm-stage">
        <div className="mm-canvas" ref={host} />
        {panel && mind && (
          <aside
            key={panel}
            className="mm-appearance"
            data-panel={panel}
            aria-label={panels[panel]}
            onKeyDown={(e) => {
              if (!(e.metaKey || e.ctrlKey) || e.altKey || e.nativeEvent.isComposing) return
              if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable]'))
                return
              const key = e.key.toLowerCase()
              if (key !== 'z' && key !== 'y') return
              e.preventDefault()
              if (key === 'y' || e.shiftKey) mind.redo()
              else mind.undo()
            }}
          >
            <div className="row between">
              {panels[panel]}
              <span className="fill cut muted">
                {panel === 'format' || panel === 'branch' || panel === 'content' ? node?.topic : ''}
              </span>
              <ToolbarIcon label={panel === 'presets' ? '关闭风格面板' : '关闭面板'} onClick={closeStyles}>
                <X />
              </ToolbarIcon>
            </div>
            {panel === 'presets' ? (
              <>
                <StylePicker value={appearanceOf(map)} onChange={setAppearance} />
                <button className="mm-to-sheet" onClick={() => toggle('sheet')}>
                  <SlidersHorizontal />
                  配色、字体与排布
                </button>
              </>
            ) : panel === 'sheet' ? (
              <SheetPanel
                map={map}
                project={project}
                onChange={(canvas) => setOptions({ canvas })}
                save={(theme) =>
                  edit((p) => {
                    p.mindThemes = [...(p.mindThemes ?? []), theme]
                  })
                }
                remove={(theme) =>
                  edit((p) => {
                    p.mindThemes = p.mindThemes?.filter((item) => item.name !== theme.name)
                  })
                }
                apply={({ style, layout, canvas }) => setOptions({ style, layout, canvas })}
                addFloating={addFloating}
              />
            ) : !node ? (
              <p className="hint mm-select-hint">请先在图中选择一个节点</p>
            ) : panel === 'format' ? (
              <div className="scroller">
                <NodeFormat key={node.id} node={node} onChange={(format) => setNode(node.id, { format })} />
              </div>
            ) : panel === 'content' ? (
              <NodeContent
                key={node.id}
                node={node}
                project={project}
                onJump={jump}
                onChange={(content) => setNode(node.id, { content })}
              />
            ) : (
              <BranchPanel
                key={node.id}
                map={map}
                node={node}
                jump={jump}
                insertParent={() => mind?.insertParent()}
                onChange={(branch) => setNode(node.id, { branch })}
              />
            )}
          </aside>
        )}
      </div>
      {failed && (
        <div role="alert" className="empty">
          画布加载失败，仍可导出 Markdown 大纲。
        </div>
      )}
      <div className="mm-status row">
        <span className="mm-count">{map.nodes.length} 个节点</span>
        <div className="mm-links row fill">
          {node?.source && <Cite project={project} source={node.source} onOpen={openSource} />}
          {node && note && (
            <ToolbarIcon
              label="打开关联笔记"
              onClick={() => pick({ tab: 'notes', noteId: note.id, category: '笔记', title: node.topic })}
            >
              <NotebookPen />
            </ToolbarIcon>
          )}
          {node?.noteId && !note && <span className="cut">笔记已移除</span>}
          {!node?.source && !node?.noteId && (
            <span className="mm-tip cut">
              {!selected
                ? '点击选择节点，拖动空白处平移'
                : node.parentId === root.id && (map.canvas?.free || node.branch?.floating)
                  ? '拖动调整位置，双击编辑主题'
                  : '双击编辑，拖动节点移动分支'}
            </span>
          )}
        </div>
        <ToolbarIcon
          label="缩小导图"
          disabled={!mind || zoom <= 20}
          onClick={() => mind?.scale(Math.max(0.2, (zoom - 10) / 100))}
        >
          <Minus />
        </ToolbarIcon>
        <button className="mm-zoom" title="恢复原始比例" onClick={() => mind?.scale(1)}>
          {zoom}%
        </button>
        <ToolbarIcon
          label="放大导图"
          disabled={!mind || zoom >= 300}
          onClick={() => mind?.scale(Math.min(3, (zoom + 10) / 100))}
        >
          <Plus />
        </ToolbarIcon>
        <ToolbarIcon label="适应画布" onClick={() => mind?.scaleFit()}>
          <Maximize />
        </ToolbarIcon>
      </div>
      {dialog === 'present' && (
        <Presentation map={map} onChange={(presentation) => setOptions({ presentation })} onClose={close} />
      )}
      {dialog === 'delete' && (
        <Dialog compact title="删除思维导图？" onClose={close}>
          <p>
            将删除「{shortTopic(root.topic)}」及全部 {map.nodes.length}{' '}
            个节点。原文和笔记会保留。此操作无法撤销。
          </p>
          <div className="actions">
            <CancelEdit />
            <button className="btn red" onClick={remove}>
              确认删除
            </button>
          </div>
        </Dialog>
      )}
      {dialog === 'export' && (
        <TaskPanel compact title="导出思维导图" onClose={close}>
          <div className="stack">
            <button className="btn" disabled={!mind || busy} onClick={png}>
              <Image />
              {busy ? '正在导出…' : '导出 PNG 图片'}
            </button>
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                download(root.topic.slice(0, 60) + '.md', exportMindMarkdown(map), 'text/markdown')
                close()
              }}
            >
              <FileText />
              导出 Markdown 大纲
            </button>
            <p className="hint">
              图片保留当前折叠状态。<strong>大纲包含所有节点。</strong>
            </p>
          </div>
        </TaskPanel>
      )}
    </section>
  )
}
