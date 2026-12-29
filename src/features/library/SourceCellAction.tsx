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
type Props = CaptureProps & { onSaved?: () => void; className?: string }

export function SourceCellAction({ onSaved, className = 'btn', ...props }: Props) {
  const [opened, show] = useState(false)
  const { source, project } = props
  const paper = project.papers.find((item) => item.id === source.paperId)
  if (!paper || !validEvidence(paper.id, source)) return null
  const excluded = paper.screening?.status === 'excluded'
  return (
    <>
      <button
        type="button"
        className={className}
        title={excluded ? '该文献已排除' : undefined}
        disabled={excluded}
        onClick={() => show(true)}
      >
        填入对比表
      </button>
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
