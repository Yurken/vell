import { useState, type ReactNode } from 'react'
import { hasResult } from './comparisonData'
import { Dialog } from '../../shared/ui'
import { paperTab } from '../../shared/model'
import type { Project, Run, Source, EditProject } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { OutcomeAction } from './OutcomeAction'
import { RunUses } from './RunUses'
import { RunDetails } from './RunDialogs'

export function RunPreview({
  returnAction,
  edit,
  project,
  run: initial,
  openSource,
  onInsert,
  pick,
  onClose,
}: {
  returnAction?: ReactNode
  edit?: EditProject
  project: Project
  run: Run
  openSource: (s: Source, fromRunId?: string) => void
  pick?: (hit: Hit) => void
  onInsert?: (run: Run) => void
  onClose: () => void
}) {
  const [selected, setSelected] = useState('')
  const run = project.runs.find((r) => r.id === selected) ?? initial
  return (
    <Dialog title="运行记录" onClose={onClose}>
      {returnAction && <div className="row">{returnAction}</div>}
      <RunDetails
        project={project}
        run={run}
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
    </Dialog>
  )
}
