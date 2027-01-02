import { lazy, Suspense, useState } from 'react'
import { FilePlus2 } from 'lucide-react'
import { TaskPanel } from '../../shared/Dialog'
import type { Project } from '../../shared/model'
import { canSupply, type OriginalRequest } from './originals'

const Recovery = lazy(() => import('./OriginalDialog'))

type Props = { project: Project; rows: OriginalRequest[]; citation?: boolean; onRecovered?: () => void }
export function RecoverOriginals({ project, rows, citation, onRecovered }: Props) {
  const [open, show] = useState(false)
  if (!rows.length) return null
  const { source, reference, title, order } = rows[0]
  const name = reference?.title || title || '原文'
  const close = () => show(false)
  return (
    <>
      {citation ? (
        <button className="cite" type="button" title="补入原件" onClick={() => show(true)}>
          <FilePlus2 />
          <span className="cut">
            {order && '[' + order + '] '}
            {name}
          </span>{' '}
          · 第 {source.page} 页 · 补入原件
        </button>
      ) : (
        <button className="btn" type="button" onClick={() => show(true)}>
          {rows.length === 1 ? '补入原件' : '从本机补入 ' + rows.length + ' 份原件'}
        </button>
      )}
      {open && (
        <Suspense
          fallback={
            <TaskPanel title="补入原件" onClose={close}>
              <span role="status">正在核对本机文献…</span>
            </TaskPanel>
          }
        >
          <Recovery projectId={project.id} rows={rows} close={close} onRecovered={onRecovered} />
        </Suspense>
      )}
    </>
  )
}

export function RecoverOriginal({
  project,
  source,
  order,
  reference,
  title,
  citation,
  onRecovered,
}: OriginalRequest & Omit<Props, 'rows'>) {
  const id = source.paperId
  if (!canSupply(project, id)) return null
  return (
    <RecoverOriginals
      key={id}
      project={project}
      rows={[{ source, reference, title, order }]}
      citation={citation}
      onRecovered={onRecovered}
    />
  )
}
