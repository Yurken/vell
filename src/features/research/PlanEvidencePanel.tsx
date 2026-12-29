import { useState } from 'react'
import type { EditProject, Project, Source } from '../../shared/model'
import { evidenceProblem, linkPlanEvidence, relationOf, type Relation } from './planEvidence'

type Props = {
  project: Project
  edit: EditProject
  source: Source
  planId: string
  returnToPlan: boolean
  onLinked: (returnToPlan: boolean) => void
  onClose: () => void
}

export default function PlanEvidencePanel({
  project,
  edit,
  source,
  planId,
  returnToPlan,
  onLinked,
  onClose,
}: Props) {
  const [target] = useState(() => {
    const version = project.plans?.find((item) => item.id === planId)?.versions[0]
    return version && { projectId: project.id, planId, version: structuredClone(version) }
  })
  const existing = target && relationOf(target.version, source)
  const [kind, setKind] = useState<Relation>(existing ?? '参考')
  const [error, setError] = useState<string>()
  const problem = error ?? evidenceProblem(project, target, source)
  const paper = project.papers.find((f) => f.id === source.paperId)
  function save() {
    if (!target || existing === kind || problem) return
    let result: string | undefined = '项目已切换，请重新选择。'
    edit((p) => {
      result = linkPlanEvidence(p, target, source, kind)
    })
    if (result) return setError(result)
    onLinked(returnToPlan)
  }
  return (
    <>
      {target && <p className="prose">{target.version.text}</p>}
      <div className="row">
        <span className="fill cut">{paper?.title ?? '已移除'}</span>
        <span className="muted">第 {source.page} 页</span>
        <select
          className="field"
          style={{ width: 94 }}
          data-focus
          aria-label="证据关系"
          value={kind}
          onChange={(e) => setKind(e.target.value as Relation)}
        >
          {['参考', '支持', '反例'].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      <p className="quote">{source.quote}</p>
      {problem ? (
        <span className="red" role="alert">
          {problem}
        </span>
      ) : (
        existing && (
          <span className="muted" role="status">
            该原文已关联为{existing}。
          </span>
        )
      )}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button className="btn primary" disabled={!!problem || existing === kind} onClick={save}>
          {returnToPlan ? '保存并返回计划' : existing ? '更新关系' : '关联依据'}
        </button>
      </div>
    </>
  )
}
