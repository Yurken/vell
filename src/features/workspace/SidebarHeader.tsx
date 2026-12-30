import { ToolbarIcon } from '../../shared/ToolbarButton'
import { LockKeyhole, Search } from 'lucide-react'
import { Wordmark } from '../../shared/ui'
import { useLockAction } from '../preferences/LockBoundary'
import type { SidebarMode } from '../preferences/sidebarMode'
import { dragRegion } from './useWindowChrome'

type ToggleProps = { toggle: () => void } & (
  | { side: 'left'; mode: SidebarMode }
  | { side: 'right'; expanded: boolean; detached?: boolean; codex?: boolean }
)

export function SidebarToggle(props: ToggleProps) {
  const left = props.side === 'left'
  const expanded = left ? props.mode === 'full' : props.expanded
  const compact = left && props.mode === 'compact'
  const show = left ? '项目导航' : props.detached ? '收回右栏' : props.codex ? '打开 Codex' : '打开 Vell'
  const hide = left ? '收起侧栏' : '收起右栏'
  return (
    <ToolbarIcon
      label={compact ? '隐藏侧栏' : expanded ? hide : show}
      title={left && props.mode === 'hidden' ? '展开侧栏' : undefined}
      data-sidebar-toggle={props.side}
      aria-expanded={expanded}
      onClick={props.toggle}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
        <rect x="1.5" y="1.5" width="13" height="13" rx="1.5" stroke="currentColor" />
        <path d={compact ? 'M4.5 2v12' : left ? 'M6.5 2v12' : 'M9.5 2v12'} stroke="currentColor" />
        {compact && <rect x="2" y="2" width="2" height="12" fill="currentColor" />}
        {expanded && <rect x={left ? 2 : 10} y="2" width="4" height="12" fill="currentColor" />}
      </svg>
    </ToolbarIcon>
  )
}

type Props = { compact: boolean; toggle: () => void; search: () => void }

export function SidebarHeader({ compact, toggle, search }: Props) {
  const lock = useLockAction()
  return (
    <div className={compact ? 'rail-top' : 'lefttop row'} {...dragRegion}>
      {!compact && (
        <div className="brand fill">
          <Wordmark />
        </div>
      )}
      {!compact && lock && (
        <ToolbarIcon label="锁定工作区" onClick={lock}>
          <LockKeyhole />
        </ToolbarIcon>
      )}
      <SidebarControls mode={compact ? 'compact' : 'full'} toggle={toggle} search={search} />
    </div>
  )
}

export function SidebarControls({ mode, toggle, search }: Omit<Props, 'compact'> & { mode: SidebarMode }) {
  return (
    <>
      <ToolbarIcon label="搜索" aria-keyshortcuts="Control+K Meta+K" onClick={search}>
        <Search />
      </ToolbarIcon>
      <SidebarToggle side="left" mode={mode} toggle={toggle} />
    </>
  )
}
