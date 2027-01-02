import { useState, type ReactNode } from 'react'
import { Pencil } from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { originState } from '../assistant/memoryOrigin'
import { rememberRun } from '../workspace/recentRuns'
import { hasResult } from './comparisonData'
import { TaskPanel } from '../../shared/ui'
import { paperTab } from '../../shared/model'
import type { Project, Run, Source, EditProject } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { OutcomeAction } from './OutcomeAction'
import { RunUses } from './RunUses'
import { RecordDialog, RunDetails } from './RunDialogs'
import { saveRecords } from './recordChanges'
import { linkedRun } from './shared'

export function RunPreview({
  returnAction,
  edit,
  project,
  run: initial,
  match,
  openSource,
  onInsert,
  pick,
  onClose,
}: {
  returnAction?: ReactNode
  edit?: EditProject
  project: Project
  run: Run
  match?: Hit['runMatch']
  openSource: (s: Source, fromRunId?: string) => void
  pick?: (hit: Hit) => void
  onInsert?: (run: Run) => void
  onClose: () => void
}) {
  const [selected, setSelected] = useState('')
  const [editing, setEditing] = useState<Run>()
  const run = project.runs.find((r) => r.id === selected) ?? initial
  const range =
    match?.kind === 'run' &&
    match.id === run.id &&
    match.range?.field === 'result' &&
    originState(project, match).status === 'current'
      ? match.range
      : undefined
  const editable = edit && hasResult(run) && !linkedRun(project, run.id)
  return (
    <TaskPanel
      title="运行记录"
      onClose={onClose}
      actions={
        editable && (
          <ToolbarIcon label="编辑" onClick={() => setEditing(run)}>
            <Pencil />
          </ToolbarIcon>
        )
      }
    >
      {returnAction && <div className="row">{returnAction}</div>}
      <RunDetails
        project={project}
        run={run}
        resultRange={range}
        openRelated={setSelected}
        onStudy={
          pick &&
          ((studyId, source) => {
            onClose()
            pick({
              studyId,
              source,
              tab: paperTab(source.paperId),
              fromRunId: run.id,
              category: '研读',
              title: '复现提纲',
            })
          })
        }
        openPaper={
          pick
            ? (id) => {
                const paper = project.papers.find((item) => item.id === id)
                if (!paper) return
                onClose()
                pick({ title: paper.title, category: '文献', tab: paperTab(id), fromRunId: run.id })
              }
            : undefined
        }
        openSource={(s) => {
          onClose()
          openSource(s, run.id)
        }}
      />
      {pick && <RunUses key={run.id} project={project} run={run} pick={pick} close={onClose} />}
      {editing && edit && (
        <RecordDialog
          project={project}
          record={editing}
          onClose={() => setEditing(undefined)}
          onSave={(next) => {
            let issue = '当前项目不可用。'
            edit((p) => {
              issue = saveRecords(p, [next], editing)
              if (!issue) rememberRun(p, editing.id)
            })
            if (issue) return issue
            setEditing(undefined)
          }}
        />
      )}
      {edit && run.status === '计划中' && (
        <div className="actions">
          <OutcomeAction key={run.id} project={project} edit={edit} run={run} open={setSelected} />
        </div>
      )}
      {hasResult(run) && onInsert && (
        <div className="actions">
          <button
            className="btn primary"
            onClick={() => {
              onClose()
              onInsert(run)
            }}
          >
            用于文稿
          </button>
        </div>
      )}
    </TaskPanel>
  )
}
