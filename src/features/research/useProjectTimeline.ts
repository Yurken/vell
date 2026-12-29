import { useMemo } from 'react'
import type { Project } from '../../shared/model'
import { timeline } from './timeline'

// Scroll offsets, the research question and assistant drafts change frequently.
// Rebuild the project history only when one of its source collections changes.
export function useProjectTimeline(project: Project) {
  const { papers, notes, plans, runs, drafts, submissions, mindMaps, mindMapId, mindNodeId, plots } = project
  return useMemo(
    () =>
      timeline({ papers, notes, plans, runs, drafts, submissions, mindMaps, mindMapId, mindNodeId, plots }),
    [papers, notes, plans, runs, drafts, submissions, mindMaps, mindMapId, mindNodeId, plots],
  )
}
