import { useMcp } from '../mcp/session'
import { ToolbarIcon, ToolbarText } from '../../shared/ToolbarButton'
import { projectNames, foldedName } from './projectNames'
import {
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Columns2,
  FileText,
  Layers,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  PanelLeft,
  PanelRight,
  Plus,
  Pin,
  PinOff,
  Radio,
  RotateCcw,
  Search,
  Settings2,
  Sun,
  X,
} from 'lucide-react'
import { paperTab, type Project, type Tab, type Theme, type Go } from '../../shared/model'
import { IconButton } from '../../shared/ui'
import { label } from './shared'
import { useTabNavigation } from './useTabNavigation'
import type { useNavigation } from './useNavigation'
import type { SearchReturn } from './useWorkspaceSearch'
import { ReturnAction } from './ReturnAction'
import type { CheckReturn } from './useCheckTrail'
import { PageTools, type ToolAccess } from '../tools/Tools'
import { NavigationLinks, TabIcon } from './NavigationLinks'
import { SidebarHeader } from './SidebarHeader'
import { dragRegion } from './useWindowChrome'
import './tabs.css'
export { TabIcon }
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
  show: (kind: 'search' | 'projects' | 'settings' | 'mcp') => void
  saveStatus: string
  hiddenTabs?: Tab[]
}) {
  const { host, remotes } = useMcp()
  const key = foldedName(p.name)
  const displayName = projects.some((item) => item.id !== p.id && foldedName(item.name) === key)
    ? projectNames(projects).get(p.id)
    : p.name
  const cmd = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'
  return (
    <aside id="left" aria-label="项目导航">
      <SidebarHeader collapse={collapse} />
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
        <NavigationLinks project={p} hiddenTabs={hiddenTabs} go={go} />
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
      <NavigationLinks project={p} hiddenTabs={hiddenTabs} go={go} shortcuts />
      <div className="row">
        <div className="save-state fill">{saveStatus}</div>
        {(host || remotes.length > 0) && (
          <ToolbarIcon
            label={host ? 'MCP 共享中 · ' + (host.access.write ? '读写' : '只读') : 'MCP 已连接'}
            onClick={() => show('mcp')}
          >
            <Radio className="blue" />
          </ToolbarIcon>
        )}
      </div>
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
  tools,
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
  tools: ToolAccess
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
    <header className="top row" {...dragRegion}>
      {openLeft && (
        <ToolbarIcon label="项目导航" onClick={openLeft}>
          <PanelLeft />
        </ToolbarIcon>
      )}
      {nav.checkReturn && <ReturnAction action={nav.checkReturn} />}
      {nav.searchReturn && <ReturnAction action={nav.searchReturn} />}
      <ToolbarIcon
        label="后退"
        title={mac ? '后退 · ⌘ [' : '后退 · Alt ←'}
        aria-keyshortcuts={mac ? 'Meta+[' : 'Alt+ArrowLeft'}
        onClick={nav.goBack}
        disabled={!nav.back}
      >
        <ChevronLeft />
      </ToolbarIcon>
      <ToolbarIcon
        label="前进"
        title={mac ? '前进 · ⌘ ]' : '前进 · Alt →'}
        aria-keyshortcuts={mac ? 'Meta+]' : 'Alt+ArrowRight'}
        onClick={nav.goForward}
        disabled={!nav.forward}
      >
        <ChevronRight />
      </ToolbarIcon>
      <div
        ref={tabList}
        className="tabs"
        {...dragRegion}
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
            <ToolbarText
              title={label(p, t)}
              aria-current={t === p.view ? 'page' : undefined}
              onClick={() => nav.activate(t)}
            >
              <TabIcon id={t} />
              <span className="cut">{label(p, t)}</span>
            </ToolbarText>
            {p.pinned?.includes(t) ? (
              <ToolbarIcon
                title="取消固定"
                label={'取消固定 ' + label(p, t)}
                className="pinned"
                onClick={() => nav.pin(t)}
              >
                <PinOff />
              </ToolbarIcon>
            ) : (
              <>
                <ToolbarIcon
                  title="固定标签"
                  label={'固定 ' + label(p, t)}
                  className="pin-tab"
                  onClick={() => nav.pin(t)}
                >
                  <Pin />
                </ToolbarIcon>
                {(p.tabs.length > 1 || t !== 'home') && (
                  <ToolbarIcon title="关闭标签" label={'关闭 ' + label(p, t)} onClick={() => nav.close(t)}>
                    <X />
                  </ToolbarIcon>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      {p.recent?.some((t) => !p.tabs.includes(t)) && (
        <ToolbarIcon
          label="重新打开关闭的标签"
          title={mac ? '重新打开 · ⇧ ⌘ T' : '重新打开 · Ctrl Shift T'}
          onClick={nav.reopen}
        >
          <RotateCcw />
        </ToolbarIcon>
      )}
      <ToolbarIcon label="打开资料" onClick={openSearch}>
        <Plus />
      </ToolbarIcon>
      <div className="fill" {...dragRegion} />
      <PageTools view={p.view} {...tools} />
      {(p.view.startsWith('pdf:') || p.view === 'write') && !!p.papers.length && (
        <ToolbarIcon label={p.split ? '关闭分屏' : '分屏写作'} aria-pressed={!!p.split} onClick={onSplit}>
          <Columns2 />
        </ToolbarIcon>
      )}
      <ToolbarIcon label={focus ? '退出专注' : '专注模式'} onClick={toggleFocus}>
        {focus ? <Minimize2 /> : <Maximize2 />}
      </ToolbarIcon>
      <ToolbarIcon label={right ? '收起右栏' : '打开 Vell'} onClick={toggleRight}>
        <PanelRight />
      </ToolbarIcon>
    </header>
  )
}
