import { projectNames, foldedName } from './projectNames'
import {
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Columns2,
  FilePenLine,
  FileText,
  FlaskConical,
  Layers,
  LockKeyhole,
  LayoutGrid,
  ListTodo,
  Network,
  Wrench,
  Library,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  NotebookPen,
  PanelLeft,
  PanelRight,
  Plus,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Send,
  Settings2,
  Sun,
  X,
} from 'lucide-react'
import { paperTab, type Project, type Tab, type Theme, type Go } from '../../shared/model'
import { IconButton, Logo } from '../../shared/ui'
import { label } from './shared'
import { useTabNavigation } from './useTabNavigation'
import type { useNavigation } from './useNavigation'
import type { SearchReturn } from './useWorkspaceSearch'
import { ReturnAction } from './ReturnAction'
import type { CheckReturn } from './useCheckTrail'

const icons = {
  home: LayoutGrid,
  plan: ListTodo,
  evidence: Network,
  tools: Wrench,
  papers: Library,
  notes: NotebookPen,
  write: FilePenLine,
  experiments: FlaskConical,
  submission: Send,
  matrix: Columns2,
}
import { pages } from '../preferences/navigation'
import { useLockAction } from '../preferences/LockBoundary'
export function TabIcon({ id }: { id: Tab }) {
  const Icon = icons[id as keyof typeof icons] ?? FileText
  return <Icon className={id.startsWith('pdf:') ? 'red' : id === 'write' ? 'blue' : ''} />
}
export function Sidebar({
  project: p,
  projects,
  go,
  theme,
  setTheme,
  collapse,
  show,
  saveStatus,
  hiddenTabs,
}: {
  project: Project
  projects: Project[]
  go: Go
  theme: Theme
  setTheme: (value: Theme) => void
  collapse: () => void
  show: (kind: 'search' | 'projects' | 'settings') => void
  saveStatus: string
  hiddenTabs?: Tab[]
}) {
  const lock = useLockAction()
  const key = foldedName(p.name)
  const displayName = projects.some((item) => item.id !== p.id && foldedName(item.name) === key)
    ? projectNames(projects).get(p.id)
    : p.name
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
        {lock && (
          <IconButton label="锁定工作区" onClick={lock}>
            <LockKeyhole />
          </IconButton>
        )}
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
        <button
          className="nav proj"
          title={'切换项目（' + cmd + ' ⇧ K）'}
          aria-keyshortcuts="Control+Shift+K Meta+Shift+K"
          onClick={() => show('projects')}
        >
          <Layers />
          <span className="cut fill">{displayName}</span>
          <ChevronsUpDown />
        </button>
        {pages
          .filter(([key]) => key === 'home' || !hiddenTabs?.includes(key))
          .map(([key, title]) => (
            <button
              key={key}
              className="nav"
              aria-label={title}
              aria-description={counts[key] ? counts[key] + ' 项' : undefined}
              aria-current={
                p.view === key || (key === 'papers' && p.view.startsWith('pdf:')) ? 'page' : undefined
              }
              onClick={() => go(key)}
            >
              <TabIcon id={key} />
              <span>{title}</span>
              {!!counts[key] && (
                <span className="count" aria-hidden="true">
                  {counts[key]}
                </span>
              )}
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
  onSplit,
  right,
}: {
  project: Project
  nav: ReturnType<typeof useNavigation> & { searchReturn?: SearchReturn; checkReturn?: CheckReturn }
  openLeft?: () => void
  openSearch: () => void
  right: boolean
  focus: boolean
  toggleFocus: () => void
  toggleRight: () => void
  onSplit: () => void
}) {
  const tabList = useTabNavigation(p, nav)
  const mac = /Mac/.test(navigator.platform)
  return (
    <header className="top row">
      {openLeft && (
        <IconButton label="项目导航" onClick={openLeft}>
          <PanelLeft />
        </IconButton>
      )}
      {nav.checkReturn && <ReturnAction action={nav.checkReturn} />}
      {nav.searchReturn && <ReturnAction action={nav.searchReturn} />}
      <IconButton
        label="后退"
        title={mac ? '后退 · ⌘ [' : '后退 · Alt ←'}
        aria-keyshortcuts={mac ? 'Meta+[' : 'Alt+ArrowLeft'}
        onClick={nav.goBack}
        disabled={!nav.back}
      >
        <ChevronLeft />
      </IconButton>
      <IconButton
        label="前进"
        title={mac ? '前进 · ⌘ ]' : '前进 · Alt →'}
        aria-keyshortcuts={mac ? 'Meta+]' : 'Alt+ArrowRight'}
        onClick={nav.goForward}
        disabled={!nav.forward}
      >
        <ChevronRight />
      </IconButton>
      <div
        ref={tabList}
        className="tabs"
        onWheel={(e) => {
          e.currentTarget.scrollLeft += e.deltaY
        }}
      >
        {p.tabs.map((t) => (
          <div
            key={t}
            draggable
            onDragStart={(e) => e.dataTransfer.setData('application/x-vell-tab', t)}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('application/x-vell-tab')) e.preventDefault()
            }}
            onDrop={(e) => {
              const from = e.dataTransfer.getData('application/x-vell-tab')
              if (from) {
                e.preventDefault()
                nav.reorder(from as Tab, t)
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              nav.pin(t)
            }}
            className={p.view === t ? 'tab selected' : 'tab'}
          >
            <button
              title={label(p, t)}
              aria-current={t === p.view ? 'page' : undefined}
              onClick={() => nav.activate(t)}
            >
              <TabIcon id={t} />
              <span className="cut">{label(p, t)}</span>
            </button>
            {p.pinned?.includes(t) ? (
              <IconButton label={'取消固定 ' + label(p, t)} className="pinned" onClick={() => nav.pin(t)}>
                <PinOff />
              </IconButton>
            ) : (
              <>
                <IconButton label={'固定 ' + label(p, t)} className="pin-tab" onClick={() => nav.pin(t)}>
                  <Pin />
                </IconButton>
                {(p.tabs.length > 1 || t !== 'home') && (
                  <IconButton label={'关闭 ' + label(p, t)} onClick={() => nav.close(t)}>
                    <X />
                  </IconButton>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      {p.recent?.some((t) => !p.tabs.includes(t)) && (
        <IconButton
          label="重新打开关闭的标签"
          title={mac ? '重新打开 · ⇧ ⌘ T' : '重新打开 · Ctrl Shift T'}
          onClick={nav.reopen}
        >
          <RotateCcw />
        </IconButton>
      )}
      <IconButton label="打开资料" onClick={openSearch}>
        <Plus />
      </IconButton>
      <div className="fill" />
      {(p.view.startsWith('pdf:') || p.view === 'write') && !!p.papers.length && (
        <IconButton label={p.split ? '关闭分屏' : '分屏写作'} aria-pressed={!!p.split} onClick={onSplit}>
          <Columns2 />
        </IconButton>
      )}
      <IconButton label={focus ? '退出专注' : '专注模式'} onClick={toggleFocus}>
        {focus ? <Minimize2 /> : <Maximize2 />}
      </IconButton>
      <IconButton label={right ? '收起右栏' : '打开 Vell'} onClick={toggleRight}>
        <PanelRight />
      </IconButton>
    </header>
  )
}
