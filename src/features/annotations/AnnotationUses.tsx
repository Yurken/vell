import { useState } from 'react'
import type { Project, EditProject } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import type { Hit } from '../workspace/find'
import { annotationUses, type AnnotationUse } from './trace'
import { statusText, reviewTarget, type Revision } from './revision'
import RevisionDialog from './RevisionDialog'

type Props = {
  project: Project
  paperId: string
  id: string
  edit: EditProject
  close: () => void
  pick: (hit: Hit) => void
}

function address(row: AnnotationUse): Hit | undefined {
  const title = row.title
  if (row.noteId) return { tab: 'notes', noteId: row.noteId, title, category: '笔记' }
  if (row.blockId && row.draftId)
    return {
      tab: 'write',
      draftId: row.draftId,
      title,
      category: '文稿',
      passage: { blockId: row.blockId, offset: 0, length: 0 },
    }
}

export default function AnnotationUses({ project, paperId, id, close, pick, edit }: Props) {
  const [review, show] = useState<Revision>()
  const rows = annotationUses(project, paperId, id)
  return (
    <TaskPanel title="标注引用" onClose={close}>
      {rows.length === 0 ? (
        <p className="muted">暂无关联笔记或文稿。</p>
      ) : (
        <ul className="scroller results annotation-uses">
          {rows.map((row) => {
            const hit = address(row)
            return (
              <li className="row" key={JSON.stringify([row.noteId, row.draftId, row.blockId])}>
                <span className="fill cut" title={row.title}>
                  {row.noteId ? '笔记' : '文稿 · 第 ' + (row.index + 1) + ' 段'} · {row.title}
                </span>
                <span className="muted">{statusText[row.status]}</span>
                {row.status === 'changed' && (
                  <button className="btn" onClick={() => show(reviewTarget(project, row))}>
                    核对
                  </button>
                )}
                {hit && (
                  <button
                    className="ghost"
                    onClick={() => {
                      close()
                      pick(hit)
                    }}
                  >
                    打开
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {review && <RevisionDialog review={review} edit={edit} close={() => show(undefined)} />}
    </TaskPanel>
  )
}
