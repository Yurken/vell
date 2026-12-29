import type { Project, Paper, Source } from '../../shared/model'
import type { Column } from './shared'
import type { CellVersion } from './types'
import { CellEvidence, CellImpact } from './CellEvidence'
import { validEvidence, validLocation } from './reviewHistory'
import './comparison.css'

type Props = {
  project: Project
  paper: Paper
  field: Column
  base: CellVersion
  form: CellVersion
  next: CellVersion
  open?: (s: Source) => void
  needsReview: boolean
  confirm: boolean
  setConfirm: (value: boolean) => void
  patch: (fields: Partial<CellVersion>) => void
}

export function CellReview({
  project,
  paper,
  field,
  base,
  form,
  next,
  open,
  needsReview,
  confirm,
  setConfirm,
  patch,
}: Props) {
  const { source } = form
  const disabled = !form.text.trim() || paper.screening?.status === 'excluded'
  return (
    <>
      {source && (
        <>
          <CellEvidence project={project} paper={paper} version={form} open={open} />
          {validEvidence(paper.id, source) ? (
            <div className="row wrap">
              <label className="row">
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={!!next.checked}
                  onChange={(e) => patch({ checked: e.target.checked, selected: false })}
                />
                已核对原文
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  disabled={!next.checked}
                  checked={!!next.selected}
                  onChange={(e) => patch({ selected: e.target.checked })}
                />
                选入综述
              </label>
            </div>
          ) : validLocation(paper.id, source) ? (
            <span className="muted">仅有页码，需补充原句或框选区域才能核对。</span>
          ) : (
            <span role="alert">出处不可用，请更换摘录或选择无。</span>
          )}
        </>
      )}
      {next.paragraph !== undefined && <p className="lib-quote">综述段落 · {next.paragraph || '空白'}</p>}
      {needsReview && (
        <>
          <CellImpact {...{ project, paper, field, base, next, open }} />
          <label className="row">
            <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            已核对变更影响
          </label>
        </>
      )}
    </>
  )
}
