import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Columns2,
  FilePenLine,
  FileText,
  FlaskConical,
  Layers,
  LayoutGrid,
  Library,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  NotebookPen,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  Send,
  Settings2,
  Sun,
  X,
} from 'lucide-react'
import { useState } from 'react'
import {
  currentProject,
  createProject,
  paperTab,
  type EditWorkspace,
  type Project,
  type Tab,
  type Theme,
  type Workspace,
  type Go,
} from '../../shared/model'
import { Dialog, IconButton, Logo } from '../../shared/ui'
import { find, label, type Hit } from './shared'
import type { useNavigation } from './useNavigation'

const icons = {
  home: LayoutGrid,
  papers: Library,
  notes: NotebookPen,
  write: FilePenLine,
  experiments: FlaskConical,
  submission: Send,
  matrix: Columns2,
}
const pages = [
  ['home', '项目概览'],
  ['papers', '文献库'],
  ['notes', '笔记'],
  ['experiments', '实验'],
  ['write', '写作'],
  ['submission', '投稿'],
] as const
function TabIcon({ id }: { id: Tab }) {
  const Icon = icons[id as keyof typeof icons] ?? FileText
  return <Icon className={id.startsWith('pdf:') ? 'red' : id === 'write' ? 'blue' : ''} />
}
export function Sidebar({
  project: p,
  go,
  theme,
  setTheme,
  collapse,
  show,
  saveStatus,
}: {
  project: Project
  go: Go
  theme: Theme
  setTheme: (value: Theme) => void
  collapse: () => void
  show: (kind: 'search' | 'projects' | 'settings') => void
  saveStatus: string
}) {
  const counts: Partial<Record<Tab, number>> = {
    papers: p.papers.length,
    notes: p.notes.length,
    experiments: p.runs.length,
  }
  const cmd = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'
  return (
    <aside id="left" aria-label="项目导航">
      <div className="lefttop row">
        <Logo />
        <div className="brand fill">Vell</div>
        <IconButton label="收起侧栏" onClick={collapse}>
          <PanelLeft />
        </IconButton>
      </div>
      <button className="nav" onClick={() => show('search')}>
        <Search />
        搜索<kbd className="key">{cmd} K</kbd>
      </button>
      <div className="sep" />
      <div className="scroller fill">
        <button className="nav proj" onClick={() => show('projects')}>
          <Layers />
          <span className="cut fill">{p.name}</span>
          <ChevronsUpDown />
        </button>
        {pages.map(([key, title]) => (
          <button
            key={key}
            className="nav"
            aria-current={
              p.view === key || (key === 'papers' && p.view.startsWith('pdf:')) ? 'page' : undefined
            }
            onClick={() => go(key)}
          >
            <TabIcon id={key} />
            {title}
            {!!counts[key] && <span className="count">{counts[key]}</span>}
          </button>
        ))}
        {p.papers.length > 0 && (
          <>
            <div className="sectionTitle">项目资料</div>
            <button
              className="nav pin"
              aria-current={p.view === 'matrix' ? 'page' : undefined}
              onClick={() => go('matrix')}
            >
              <Columns2 />
              文献对比
            </button>
            {p.papers.slice(0, 5).map((f) => (
              <button key={f.id} className="nav pin" title={f.title} onClick={() => go(paperTab(f.id))}>
                <FileText className="red" />
                <span className="cut">{f.title}</span>
              </button>
            ))}
          </>
        )}
      </div>
      <div className="save-state">{saveStatus}</div>
      <div className="row sfoot">
        <button className="nav fill" onClick={() => show('settings')}>
          <Settings2 />
          设置
        </button>
        <div className="segments">
          {(
            [
              ['light', Sun, '亮色'],
              ['dark', Moon, '暗色'],
              ['system', Monitor, '跟随系统'],
            ] as const
          ).map(([key, I, text]) => (
            <IconButton label={text} key={key} onClick={() => setTheme(key)} aria-pressed={theme === key}>
              <I />
            </IconButton>
          ))}
        </div>
      </div>
    </aside>
  )
}

export function TabBar({
  project: p,
  nav,
  openLeft,
  openSearch,
  focus,
  toggleFocus,
  toggleRight,
  right,
}: {
  project: Project
  nav: ReturnType<typeof useNavigation>
  openLeft?: () => void
  openSearch: () => void
  right: boolean
  focus: boolean
  toggleFocus: () => void
  toggleRight: () => void
}) {
  return (
    <header className="top row">
      {openLeft && (
        <IconButton label="项目导航" onClick={openLeft}>
          <PanelLeft />
        </IconButton>
      )}
      <IconButton label="后退" onClick={nav.goBack} disabled={!nav.back}>
        <ChevronLeft />
      </IconButton>
      <IconButton label="前进" onClick={nav.goForward} disabled={!nav.forward}>
        <ChevronRight />
      </IconButton>
      <div
        className="tabs"
        onWheel={(e) => {
          e.currentTarget.scrollLeft += e.deltaY
        }}
      >
        {p.tabs.map((t) => (
          <div
            key={t}
            className={p.view === t ? 'tab selected' : 'tab'}
            ref={(node) => {
              if (node && p.view === t && node.parentElement) {
                const parent = node.parentElement
                if (
                  node.offsetLeft < parent.scrollLeft ||
                  node.offsetLeft + node.offsetWidth > parent.scrollLeft + parent.clientWidth
                )
                  parent.scrollLeft = node.offsetLeft
              }
            }}
          >
            <button
              title={label(p, t)}
              aria-current={t === p.view ? 'page' : undefined}
              onClick={() => nav.go(t)}
            >
              <TabIcon id={t} />
              <span className="cut">{label(p, t)}</span>
            </button>
            {(p.tabs.length > 1 || t !== 'home') && (
              <IconButton label={'关闭 ' + label(p, t)} onClick={() => nav.close(t)}>
                <X />
              </IconButton>
            )}
          </div>
        ))}
      </div>
      <IconButton label="打开资料" onClick={openSearch}>
        <Plus />
      </IconButton>
      <div className="fill" />
      <IconButton label={focus ? '退出专注' : '专注模式'} onClick={toggleFocus}>
        {focus ? <Minimize2 /> : <Maximize2 />}
      </IconButton>
      <IconButton label={right ? '收起右栏' : '打开 Vell'} onClick={toggleRight}>
        <PanelRight />
      </IconButton>
    </header>
  )
}
export function SearchDialog({
  project,
  onPick,
  onClose,
}: {
  project: Project
  onPick: (hit: Hit) => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const hits = find(project, q)
  return (
    <Dialog title="搜索项目" onClose={onClose}>
      <input
        data-focus
        className="field"
        type="search"
        placeholder="搜索项目内容或前往页面"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (!e.nativeEvent.isComposing && e.key === 'Enter' && hits.length) {
            e.preventDefault()
            onPick(hits[0])
          }
        }}
      />
      <div className="scroller results">
        {hits.map((hit, i) => (
          <button className="list-row" key={i} onClick={() => onPick(hit)}>
            <TabIcon id={hit.tab} />
            <span className="cut fill">{hit.title}</span>
            <span className="muted">{hit.category}</span>
          </button>
        ))}
        {!hits.length && <p className="muted">未找到匹配的资料</p>}
      </div>
    </Dialog>
  )
}

export function ProjectDialog({
  workspace,
  update,
  onClose,
  blocked,
}: {
  workspace: Workspace
  update: EditWorkspace
  onClose: () => void
  blocked: boolean
}) {
  const [name, setName] = useState('')
  const p = currentProject(workspace)
  function select(id?: string) {
    update((w) => {
      if (id) w.active = id
      else {
        const project = createProject(name.trim())
        w.projects.unshift(project)
        w.active = project.id
      }
    })
    onClose()
  }
  return (
    <Dialog title="项目" onClose={onClose}>
      <div className="scroller results">
        {workspace.projects.map((item) => (
          <button key={item.id} className="list-row" disabled={blocked} onClick={() => select(item.id)}>
            <BookOpen />
            <span className="cut fill">{item.name}</span>
            {p.id === item.id && <Check />}
          </button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!blocked && name.trim()) select()
        }}
      >
        <input
          data-focus
          className="field fill"
          aria-label="项目名称"
          maxLength={90}
          placeholder="新项目名称"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn primary" disabled={blocked || !name.trim()}>
          新建项目
        </button>
      </form>
      {blocked && <p>请先停止当前任务或等待导入完成。</p>}
    </Dialog>
  )
}
