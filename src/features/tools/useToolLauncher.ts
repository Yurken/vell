import { useState } from 'react'
import type { useLayout } from '../workspace/useLayout'
import type { CheckControls } from '../workspace/useCheckTrail'
import { unavailable, type ToolId, type ToolMode } from './catalog'

export function useToolLauncher(
  blocked: boolean,
  layout: ReturnType<typeof useLayout>,
  checks: CheckControls,
  discover: () => void,
) {
  const [panel, setPanel] = useState<ToolMode>()
  const reviewing = checks.resume && !checks.resume.review
  const mode = panel ?? (reviewing ? 'check' : undefined)
  function launch(id: ToolId) {
    if (unavailable(id, blocked)) return
    if (id === 'discover') {
      layout.after()
      discover()
    } else if (id === 'backup' || id === 'temporary' || id === 'global' || id === 'capture') {
      layout.setOverlay(id)
    } else {
      layout.setOverlay(undefined)
      setPanel(id)
    }
  }
  function setMode(next?: ToolMode) {
    if (mode === 'check' && !next) checks.clear()
    setPanel(next)
  }
  return { mode, setMode, launch, blocked }
}
