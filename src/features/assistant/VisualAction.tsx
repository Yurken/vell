import { lazy, Suspense, useState } from 'react'
import { Network, Workflow } from 'lucide-react'
import type { EditProject, Message, Project } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { runMindDrawing } from '../mindmap/mindDrawing'
import { orderedMindNodes } from '../mindmap/maps'
import { DiagramSvg } from '../plots/DiagramSvg'
import { DrawingControls } from '../plots/DrawingControls'
import { drawingOptions, runDrawing } from '../plots/drawingSession'
import type { DrawingJob, DrawingResult } from '../plots/drawingPlan'
import { checkPlotLimit } from '../plots/model'
import { saveDrawing } from '../mcp/domain/visuals'
import type { Hit } from '../workspace/find'
import { saveVisual, visualDraft, visualTarget } from './visualDraft'
import type { VisualProposal } from './visualProposal'

const MindPreview = lazy(() => import('./MindPreview'))

type Props = {
  proposal: VisualProposal
  message: Message
  project: Project
  edit: EditProject
  pick: (hit: Hit) => void
}

export default function VisualAction({ proposal, message, project, edit, pick }: Props) {
  const [opened, show] = useState<{
    proposal: VisualProposal
    draft: ReturnType<typeof visualDraft>
  }>()
  const preview = opened?.draft
  const [error, report] = useState('')
  const [options, setOptions] = useState(() => drawingOptions())
  const target = visualTarget(project, proposal)
  const diagram = proposal.kind === 'diagram'
  const label = diagram ? '示意图' : '思维导图'
  const action = (target ? '打开' : '预览') + label

  async function save() {
    if (!opened) return
    let hit: Hit | undefined
    try {
      const draft = opened.draft
      if ('kind' in draft) {
        show(undefined)
        const job: DrawingJob = { target: draft }
        const save = (result: DrawingResult) =>
          edit((p) => {
            if (job.before) saveDrawing(p, job, result)
            else {
              hit = saveVisual(p, message, opened.proposal, result.diagram)
              if (hit?.plotId !== job.target.id) throw Error('草案已变更，请重新预览。')
            }
          })
        const result = await runDrawing({
          project,
          edit,
          job,
          options,
          handoff: { save, check: (target) => checkPlotLimit(project, target) },
        })
        if (!result) return
        save(result)
      } else {
        show(undefined)
        const map = await runMindDrawing({ project, edit, target: draft })
        if (!map) return
        edit((p) => {
          hit = saveVisual(p, message, opened.proposal, map)
          if (hit?.mindMapId === map.id) {
            p.mindMapId = map.id
            p.mindNodeId = map.nodes[0].id
          }
        })
        if (hit?.mindMapId === map.id) return
      }
    } catch (e) {
      show(opened)
      return report(e instanceof Error ? e.message : '未能新建' + label)
    }
    if (!hit) {
      show(opened)
      return report('草案已变更，请重新预览。')
    }
    show(undefined)
    pick(hit)
  }

  return (
    <>
      <button
        className="list-row visual-action"
        aria-haspopup={target ? undefined : 'dialog'}
        onClick={() => {
          if (target) return pick(target)
          report('')
          show({ proposal, draft: visualDraft(proposal) })
        }}
      >
        {diagram ? <Workflow /> : <Network />}
        <span className="fill cut">{target?.title ?? proposal.input.title}</span>
        <span className="muted">{action}</span>
      </button>
      {preview && (
        <TaskPanel placement="wide" title={'预览' + label} onClose={() => show(undefined)}>
          <div
            className="scroller visual-preview"
            role="region"
            aria-label={proposal.input.title}
            tabIndex={0}
          >
            {'kind' in preview ? (
              <>
                <strong>{preview.name}</strong>
                <DiagramSvg diagram={preview} />
              </>
            ) : (
              <>
                <Suspense
                  fallback={
                    <div className="visual-map muted" role="status">
                      正在加载导图…
                    </div>
                  }
                >
                  <MindPreview map={preview} />
                </Suspense>
                <details>
                  <summary>导图大纲 · {preview.nodes.length} 个节点</summary>
                  {Array.from(orderedMindNodes(preview), ({ node, depth }) => (
                    <div key={node.id} style={{ marginInlineStart: depth * 18 }}>
                      {depth <= 1 ? <strong>{node.topic}</strong> : node.topic}
                    </div>
                  ))}
                </details>
              </>
            )}
          </div>
          {error && (
            <p className="red" role="alert">
              {error}
            </p>
          )}
          <div className="actions wrap">
            {diagram && <DrawingControls value={options} change={setOptions} />}
            <button className="btn" data-focus onClick={() => show(undefined)}>
              取消
            </button>
            <button className="btn primary" onClick={save}>
              {diagram ? '新建画布并打开' : '新建导图并打开'}
            </button>
          </div>
        </TaskPanel>
      )}
    </>
  )
}
