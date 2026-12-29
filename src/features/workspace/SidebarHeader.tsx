import { ToolbarIcon } from '../../shared/ToolbarButton'
import { LockKeyhole, PanelLeft } from 'lucide-react'
import { Logo } from '../../shared/ui'
import { useLockAction } from '../preferences/LockBoundary'
import { dragRegion } from './useWindowChrome'

export function SidebarHeader({ collapse }: { collapse: () => void }) {
  const lock = useLockAction()
  return (
    <div className="lefttop row" {...dragRegion}>
      <Logo />
      <div className="brand fill">Vell</div>
      {lock && (
        <ToolbarIcon label="锁定工作区" onClick={lock}>
          <LockKeyhole />
        </ToolbarIcon>
      )}
      <ToolbarIcon label="收起侧栏" onClick={collapse}>
        <PanelLeft />
      </ToolbarIcon>
    </div>
  )
}
