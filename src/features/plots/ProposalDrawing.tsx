import { useState } from 'react'
import type { EditProject, Project } from '../../shared/model'
import type { Assistant } from '../assistant/useAssistant'
import { saveVisual } from '../assistant/visualDraft'
import type { Hit } from '../workspace/find'
import { DrawingQueue } from './drawingPlan'
import { drawingOptions } from './drawingSession'
import { LiveDrawing } from './LiveDrawing'

// This player is local to the open project. A model proposal has no permission
// to write a plot or take over the independent MCP drawing session.
export function ProposalDrawing({
  preview,
  project,
  edit,
  pick,
  notify,
  background,
  dismiss,
  stop,
}: {
  preview: NonNullable<Assistant['drawingPreview']>
  project: Project
  edit: EditProject
  pick: (hit: Hit) => void
  notify: (message: string) => void
  background: () => void
  dismiss: () => void
  stop: () => Promise<void>
}) {
  const { diagram, before, part, interval } = preview
  const message = project.messages.find((m) => m.id === preview.id && m.sessionId === project.sessionId)
  const proposal = message?.visuals?.find((v) => v.kind === 'diagram')
  // A proposal contains all validated lines so far. Start each update at the
  // last painted sheet so incoming batches cannot advance a paused player.
  const [queue, setQueue] = useState(() => new DrawingQueue({ target: diagram, before, pending: true }, 0))
  if (queue.job.target !== diagram)
    setQueue(new DrawingQueue({ target: diagram, before: queue.sheet, pending: true }, 0))
  const ready = !!message && !message.busy && !!proposal && !proposal.savedId && !message.error

  function save() {
    if (!ready || !message || !proposal) return
    try {
      let hit: Hit | undefined
      edit((p) => {
        hit = saveVisual(p, message, proposal, diagram)
      })
      if (!hit) return notify('草案已变更，请重新预览。')
      dismiss()
      pick(hit)
    } catch (error) {
      notify(error instanceof Error ? error.message : '未能新建画布。')
    }
  }

  function close() {
    dismiss()
    if (message?.busy) void stop()
  }

  return (
    <LiveDrawing
      session={{
        queue,
        options: drawingOptions(),
        finish: close,
        preview: { part, interval, ready, save, background },
      }}
      notify={notify}
    />
  )
}
