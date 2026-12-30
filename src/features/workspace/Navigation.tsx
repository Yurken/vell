import type { ReactNode } from 'react'
import { useMcp } from '../mcp/session'
import { useAvailableVersion } from '../preferences/appUpdates'
import { ToolbarIcon, ToolbarText } from '../../shared/ToolbarButton'
import { projectNames, foldedName } from './projectNames'
import {
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Columns2,
  Download,
  LockKeyhole,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Plus,
  Pin,
  PinOff,
  Radio,
  RotateCcw,
  Settings2,
  Sun,
  X,
} from 'lucide-react'
import type { Project, Tab, Theme, Go } from '../../shared/model'
import { IconButton, Logo } from '../../shared/ui'
import { tabTitle, useTabNavigation } from './useTabNavigation'
import type { useNavigation } from './useNavigation'
import type { SearchReturn } from './useWorkspaceSearch'
import { ReturnAction } from './ReturnAction'
import type { CheckReturn } from './useCheckTrail'
import { PageTools, type ToolAccess } from '../tools/Tools'
import { NavigationLinks, RecentLinks, TabIcon } from './NavigationLinks'
import { SidebarControls, SidebarHeader } from './SidebarHeader'
import { useLockAction } from '../preferences/LockBoundary'
import { dragRegion } from './useWindowChrome'
import './tabs.css'
export { TabIcon }
export function Sidebar({
  project: p,
  projects,
  go,
  pick,
  theme,
  setTheme,
  compact,
  toggle,
  show,
  saveStatus,
  hiddenTabs,
}: {
  project: Project
  projects: Project[]
  go: Go
  pick: ReturnType<typeof useNavigation>['pick']
  theme: Theme
  setTheme: (value: Theme) => void
  compact: boolean
  toggle: () => void
  show: (kind: 'search' | 'projects' | 'settings' | 'mcp' | 'updates') => void
  saveStatus: string
  hiddenTabs?: Tab[]
}) {
  const { host, remotes } = useMcp()
  const version = useAvailableVersion()
  const update = version && (
    <ToolbarIcon label={'查看 Vell ' + version + ' 更新'} onClick={() => show('updates')}>
      <Download className="blue" />
    </ToolbarIcon>
  )
  const lock = useLockAction()
  const key = foldedName(p.name)
  const displayName = projects.some((item) => item.id !== p.id && foldedName(item.name) === key)
    ? projectNames(projects).get(p.id)
    : p.name
  const header = <SidebarHeader compact={compact} toggle={toggle} search={() => show('search')} />
  const mcp = (host || remotes.length > 0) && (
    <ToolbarIcon
      label={host ? 'MCP 共享中 · ' + (host.access.write ? '读写' : '只读') : 'MCP 已连接'}
      onClick={() => show('mcp')}
    >
      <Radio className="blue" />
    </ToolbarIcon>
  )
  if (compact)
    return (
      <aside id="rail" aria-label="项目导航">
        {header}
        <div className="rail-main scroller fill">
          <ToolbarIcon
            label="切换项目"
            title={'切换项目 · ' + displayName}
            aria-keyshortcuts="Control+Shift+K Meta+Shift+K"
            onClick={() => show('projects')}
          >
            <Logo />
          </ToolbarIcon>
          <NavigationLinks project={p} hiddenTabs={hiddenTabs} go={go} compact />
          <NavigationLinks project={p} hiddenTabs={hiddenTabs} go={go} shortcuts compact />
        </div>
        <div className="rail-foot">
          {update}
          {mcp}
          {lock && (
            <ToolbarIcon label="锁定工作区" onClick={lock}>
              <LockKeyhole />
            </ToolbarIcon>
          )}
          <ToolbarIcon label="设置" onClick={() => show('settings')}>
            <Settings2 />
          </ToolbarIcon>
        </div>
      </aside>
    )
  return (
    <aside id="left" aria-label="项目导航">
      {header}
      <div className="scroller fill">
        <button
          className="nav proj"
          title="切换项目"
          aria-keyshortcuts="Control+Shift+K Meta+Shift+K"
          onClick={() => show('projects')}
        >
          <span className="cut fill">{displayName}</span>
          <ChevronsUpDown />
        </button>
        <NavigationLinks project={p} hiddenTabs={hiddenTabs} go={go} />
        <RecentLinks project={p} pick={pick} />
      </div>
      <NavigationLinks project={p} hiddenTabs={hiddenTabs} go={go} shortcuts />
      <div className="row">
        <div className="save-state fill">{saveStatus}</div>
        {update}
        {mcp}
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
  rightToggle,
  onSplit,
}: {
  project: Project
  nav: ReturnType<typeof useNavigation> & { searchReturn?: SearchReturn; checkReturn?: CheckReturn }
  tools: ToolAccess
  openLeft?: () => void
  openSearch: () => void
  rightToggle: ReactNode
  focus: boolean
  toggleFocus: () => void
  onSplit: () => void
}) {
  const tabList = useTabNavigation(p, nav)
  const mac = /Mac/.test(navigator.platform)
  return (
    <header className="top row" {...dragRegion}>
      {openLeft && <SidebarControls mode="hidden" toggle={openLeft} search={openSearch} />}
      {nav.checkReturn && <ReturnAction action={nav.checkReturn} />}
      {nav.searchReturn && <ReturnAction action={nav.searchReturn} />}
      <ToolbarIcon
        label="后退"
        aria-keyshortcuts={mac ? 'Meta+[' : 'Alt+ArrowLeft'}
        onClick={nav.goBack}
        disabled={!nav.back}
      >
        <ChevronLeft />
      </ToolbarIcon>
      <ToolbarIcon
        label="前进"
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
        {p.tabs.map((t) => {
          const title = tabTitle(p, t)
          return (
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
                title={title}
                aria-current={t === p.view ? 'page' : undefined}
                onClick={() => nav.activate(t)}
              >
                <TabIcon id={t} />
                <span className="cut">{title}</span>
              </ToolbarText>
              {p.pinned?.includes(t) ? (
                <ToolbarIcon
                  title="取消固定"
                  label={'取消固定 ' + title}
                  className="pinned"
                  onClick={() => nav.pin(t)}
                >
                  <PinOff />
                </ToolbarIcon>
              ) : (
                <>
                  <ToolbarIcon
                    title="固定标签"
                    label={'固定 ' + title}
                    className="pin-tab"
                    onClick={() => nav.pin(t)}
                  >
                    <Pin />
                  </ToolbarIcon>
                  {(p.tabs.length > 1 || t !== 'home') && (
                    <ToolbarIcon title="关闭标签" label={'关闭 ' + title} onClick={() => nav.close(t)}>
                      <X />
                    </ToolbarIcon>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>
      {p.recent?.some((t) => !p.tabs.includes(t)) && (
        <ToolbarIcon
          label="重新打开关闭的标签"
          aria-keyshortcuts="Control+Shift+T Meta+Shift+T"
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
      {rightToggle}
    </header>
  )
}
