import { ToolbarIcon } from '../../shared/ToolbarButton'
import { Table2 } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import type { Source, Project, EditProject, Note } from '../../shared/model'
import { validEvidence } from './reviewHistory'

const SourceCellDialog = lazy(() => import('./SourceCellDialog'))

export type CaptureProps = {
  project: Project
  edit: EditProject
  source: Source
  text?: string
  note?: Note
}
type Props = CaptureProps & { iconOnly?: boolean; onSaved?: () => void; className?: string }

export function SourceCellAction({ iconOnly, onSaved, className = 'btn', ...props }: Props) {
  const [opened, show] = useState(false)
  const { source, project } = props
  const paper = project.papers.find((item) => item.id === source.paperId)
  if (!paper || !validEvidence(paper.id, source)) return null
  const excluded = paper.screening?.status === 'excluded'
  return (
    <>
      {iconOnly ? (
        <ToolbarIcon
          label="填入对比表"
          title={excluded ? '填入对比表 · 该文献已排除' : undefined}
          disabled={excluded}
          onClick={() => show(true)}
        >
          <Table2 />
        </ToolbarIcon>
      ) : (
        <button
          type="button"
          className={className}
          title={excluded ? '该文献已排除' : undefined}
          disabled={excluded}
          onClick={() => show(true)}
        >
          填入对比表
        </button>
      )}
      {opened && (
        <Suspense fallback={null}>
          <SourceCellDialog
            key={project.id + ':' + paper.id}
            {...props}
            paper={paper}
            close={() => show(false)}
            finish={() => {
              show(false)
              onSaved?.()
            }}
          />
        </Suspense>
      )}
    </>
  )
}
