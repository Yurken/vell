import { lazy } from 'react'
import { TaskPanel } from '../../shared/ui'
import type { ToolProps } from './Tools'
import { type ToolMode, toolLabel } from './catalog'
import { DraftCheck } from './DraftCheck'
import { ProjectPackage } from './ProjectPackage'
import { PackageCheck } from './PackageCheck'
import { useTools } from './useTools'
const GithubTool = lazy(() => import('./GithubTool'))
const TextTool = lazy(() => import('./TextTool'))
const SlidesPanel = lazy(() => import('./SlidesPanel'))
const Resources = lazy(() => import('./ResourceTool'))

export type PanelProps = ToolProps & { mode: ToolMode; setMode: (mode?: ToolMode) => void }

export default function ToolPanel(props: PanelProps) {
  const { mode, project, notify, checks, setMode } = props
  const close = () => setMode()
  switch (mode) {
    case 'translation':
    case 'markdown':
      return <TextTool {...props} mode={mode} close={close} />
    case 'github':
      return <GithubTool {...props} close={close} />
    case 'slides':
      return <SlidesPanel {...props} close={close} />
    case 'check':
      return <DraftCheck project={project} checks={checks} close={close} />
    case 'package':
    case 'verify':
      return <Packages project={project} mode={mode} notify={notify} close={close} />
    default:
      return <Resources {...props} mode={mode} close={close} />
  }
}

function Packages({
  project,
  mode,
  notify,
  close,
}: Pick<ToolProps, 'project' | 'notify'> & { mode: 'package' | 'verify'; close: () => void }) {
  const t = useTools(project, notify)
  return (
    <TaskPanel
      title={toolLabel(mode)!}
      onClose={() => {
        if (!t.busy) close()
      }}
    >
      {mode === 'verify' ? (
        <PackageCheck />
      ) : (
        <ProjectPackage project={project} busy={t.busy} save={(attach) => void t.save('zip', attach)} />
      )}
      {t.busy && <p role="status">正在处理…</p>}
      {t.error && (
        <p role="alert" className="red">
          {t.error}
        </p>
      )}
    </TaskPanel>
  )
}
