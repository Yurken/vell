import { lazy, Suspense, useState } from 'react'
import type { Project, Draft, Block, Paper, Source } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { quoteRepairTarget, quoteSlot } from './quoteRepair'

const RestoreQuotePage = lazy(() => import('./RestoreQuotePage'))

// Immutable workspace views share their indexes. The click and the final
// write both resolve against the original arrays, never these display caches.
const papers = new WeakMap<Paper[], Map<string, Paper>>()
const blocks = new WeakMap<Block[], Map<string, Block>>()
function lookup<T extends { id: string }>(index: WeakMap<T[], Map<string, T>>, records: T[], id: string) {
  let byId = index.get(records)
  if (!byId) {
    byId = new Map(records.map((record) => [record.id, record]))
    index.set(records, byId)
  }
  return byId.get(id)
}

type Props = {
  project: Project
  draft: Draft
  blockId: string
  block?: Block
  source: Pick<Source, 'paperId' | 'page'>
  onSaved?: () => void
}

export function RestoreQuote({ project, draft, blockId, block, source, onSaved }: Props) {
  const [opened, show] = useState<ReturnType<typeof quoteRepairTarget>>()
  if (!opened) {
    const paper = lookup(papers, project.papers, source.paperId)
    const current = block?.id === blockId ? block : lookup(blocks, draft.blocks, blockId)
    if (quoteSlot(paper, current, source) === undefined) return null
  }
  const open = () => show(quoteRepairTarget(project, draft, blockId, source))
  const close = () => show(undefined)
  return (
    <>
      <button type="button" className="ghost" onClick={open}>
        补选原句
      </button>
      {opened && (
        <TaskPanel title="补选原句" onClose={close}>
          <div className="row">
            <strong className="fill cut" title={opened.target.title}>
              {opened.target.title}
            </strong>
            <span className="muted">第 {opened.target.page} 页</span>
          </div>
          <Suspense fallback={<span role="status">正在读取原件…</span>}>
            <RestoreQuotePage
              {...opened}
              done={() => {
                close()
                onSaved?.()
              }}
            />
          </Suspense>
        </TaskPanel>
      )}
    </>
  )
}
