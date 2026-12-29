import { useEffect, useState } from 'react'
import { paperTab, uid, type Go, type Project } from '../../shared/model'
import type { LibraryProps } from '../library/shared'
import type { DiscoveryResume } from '../library/discoveryResume'
import type { SearchReturn } from './useWorkspaceSearch'

type Trail = { projectId: string; paperId: string; resume: DiscoveryResume; from: 'matrix' | 'papers' }

// Keep one return point in the current workspace session. Never persist an
// imported file, paste buffer or unchecked online search to project storage.
export function useDiscoveryTrail(project: Project, go: Go) {
  const [trail, remember] = useState<Trail>()
  const [request, set] = useState<LibraryProps['discover']>()
  const live =
    !!trail &&
    trail.projectId === project.id &&
    project.tabs.includes(paperTab(trail.paperId)) &&
    project.papers.some((p) => p.id === trail.paperId)
  useEffect(() => {
    if (trail && !live) remember(undefined)
  }, [trail, live])
  const back: SearchReturn | undefined =
    live && project.view === paperTab(trail.paperId)
      ? {
          label: '返回发现文献',
          blocked: false,
          go: () => {
            set({ id: uid(), query: trail.resume.query, resume: trail.resume })
            remember(undefined)
            go(trail.from)
          },
        }
      : undefined
  return {
    request,
    back,
    consumed: () => set(undefined),
    retain: (paperId: string, resume: DiscoveryResume) =>
      remember({
        projectId: project.id,
        paperId,
        resume,
        from: project.view === 'matrix' ? 'matrix' : 'papers',
      }),
  }
}
