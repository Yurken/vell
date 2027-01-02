import { useState } from 'react'
import type { EditProject, Project, Source } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import type { VersionAnchor } from './versionImpact'
import { confirmReview, prepareReview, type Approval, type VersionPair } from './versionReview'
import type { ReadVersion } from './versionMatch'

type Props = {
  pair: VersionPair
  project: Project
  edit: EditProject
  row: VersionAnchor
  candidate?: Source
  data?: ReadVersion
  pick?: (hit: Hit) => void
  close: () => void
}
export function VersionUses({ pair, project, edit, row, candidate, data, pick, close }: Props) {
  const [pending, review] = useState<{ approval: Approval; title: string }>()
  const [message, report] = useState('')
  const [limit, show] = useState(30)
  const isMark = pending && 'annotationId' in pending.approval.request.action
  function confirm() {
    if (!pending || !data || !candidate) return
    let error = '项目已变更，请重新核对'
    edit((p) => {
      error = confirmReview(p, pending.approval, data)
    })
    report(error || (isMark ? '已复制到新版' : '已补充新版引用'))
    review(undefined)
  }
  return (
    <div className="vr-uses">
      {message && (
        <div role="status" className="vr-status">
          {message}
        </div>
      )}
      {row.uses.slice(0, limit).map(({ category, title, hit, action }, i) => {
        const decision =
          data &&
          candidate &&
          action &&
          prepareReview(project, { pair, origin: row.source, candidate, action })
        const link = pick && hit
        return (
          <div className="row vr-use" key={i}>
            <span className="muted">{category}</span>
            {link ? (
              <button
                className="link fill cut"
                title={title}
                onClick={() => {
                  close()
                  pick(hit)
                }}
              >
                {title}
              </button>
            ) : (
              <span className="fill cut" title={title}>
                {title}
              </span>
            )}
            {typeof decision === 'string' ? (
              <span className="muted">{decision}</span>
            ) : (
              decision &&
              action && (
                <button className="btn" onClick={() => review({ approval: decision, title })}>
                  {'annotationId' in action ? '复制标注' : '补充新版引用'}
                </button>
              )
            )}
          </div>
        )
      })}
      {row.uses.length > limit && (
        <button className="ghost" onClick={() => show(limit + 30)}>
          显示更多
        </button>
      )}
      {pending && data && candidate && (
        <TaskPanel title={isMark ? '复制标注到新版？' : '补充新版引用？'} onClose={() => review(undefined)}>
          <span>{pending.title}</span>
          <blockquote className="quote">{pending.approval.request.candidate.quote}</blockquote>
          <span>
            旧版第 {pending.approval.request.origin.page} 页 → 新版第{' '}
            {pending.approval.request.candidate.page} 页
          </span>
          <span className="hint">
            {isMark ? '保留旧版标注，复制样式与备注。' : '保留原段落和已有引用，追加新版出处。'}
          </span>
          <div className="actions">
            <button className="btn" data-focus onClick={() => review(undefined)}>
              取消
            </button>
            <button className="btn primary" onClick={confirm}>
              {isMark ? '确认复制' : '确认补充'}
            </button>
          </div>
        </TaskPanel>
      )}
    </div>
  )
}
