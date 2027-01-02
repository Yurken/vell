import { useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import type { Project, Draft, Submission, EditProject } from '../../shared/model'
import type { CheckControls } from '../workspace/useCheckTrail'
import { PreparationChecks } from './PreparationChecks'
import { download } from '../../shared/files'
import { archived } from './revisions'
import { emptyMaterials, fieldLabels, manuscriptAbstract, type Field } from './materials'

type Props = {
  entry: Submission
  draft?: Draft
  project: Project
  edit: EditProject
  initial?: Field
  trail: CheckControls
  close: () => void
  ask: (letter: boolean | 'abstract') => void
}
export function Preparation({ entry, draft, project, edit, initial, trail, close, ask }: Props) {
  const [field, select] = useState<Field>(initial ?? 'abstract')
  const locked = archived(project, entry.id)
  const value = entry.materials?.[field] ?? ''
  const abstract = !locked && draft && field === 'abstract' && !value.trim() ? manuscriptAbstract(draft) : ''
  const change = (next: string) =>
    edit((p) => {
      const s = p.submissions.find((x) => x.id === entry.id)
      if (s && !archived(p, s.id)) (s.materials ??= emptyMaterials())[field] = next
    })
  return (
    <TaskPanel title="投稿材料" onClose={close}>
      <span className="cut">
        {entry.venue} · 第 {entry.round ?? 1} 轮
      </span>
      <div className="row wrap">
        <div className="segments">
          {(Object.keys(fieldLabels) as Field[]).map((k) => (
            <button key={k} aria-pressed={k === field} onClick={() => select(k)}>
              {fieldLabels[k]}
            </button>
          ))}
        </div>
        <div className="fill" />
        {abstract && !locked && (
          <button className="ghost" onClick={() => change(abstract)}>
            从正文提取
          </button>
        )}
      </div>
      {field === 'review' && <PreparationChecks {...{ entry, draft, project, locked, trail, close }} />}
      <textarea
        className="field"
        key={field}
        value={value}
        aria-label={fieldLabels[field] + '内容'}
        rows={10}
        readOnly={locked}
        onChange={(e) => change(e.target.value)}
      />
      {entry.snapshot && !locked && (
        <p className="hint">
          <strong>本轮送审稿已冻结。</strong>此处修改仅保留在工作草稿中。
        </p>
      )}
      <div className="actions">
        {draft && !locked && (
          <button
            className="ghost"
            disabled={!draft.blocks.some((b) => !!b.text.trim())}
            onClick={() => {
              close()
              ask(field === 'abstract' ? 'abstract' : field === 'letter')
            }}
          >
            {field === 'review' ? '请 Vell 预审' : '起草' + fieldLabels[field]}
          </button>
        )}
        <button
          className="btn"
          disabled={!value.trim()}
          onClick={() => download(entry.venue + '-' + fieldLabels[field] + '.txt', value, 'text/plain')}
        >
          导出文本
        </button>
        <button className="btn primary" onClick={close}>
          完成
        </button>
      </div>
    </TaskPanel>
  )
}
