import { LockKeyhole, PanelLeft } from 'lucide-react'
import { IconButton, Logo } from '../../shared/ui'
import { useLockAction } from '../preferences/LockBoundary'
import { dragRegion } from './useWindowChrome'

export function SidebarHeader({ collapse }: { collapse: () => void }) {
  const lock = useLockAction()
  return (
    <div className="lefttop row" {...dragRegion}>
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
  )
}
