import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import type { Project, Draft, Submission, EditProject } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { download } from '../../shared/files'
import { archived } from './revisions'
import { emptyMaterials, fieldLabels, checks, manuscriptAbstract, type Field } from './materials'

type Props = {
  entry: Submission
  draft?: Draft
  project: Project
  edit: EditProject
  initial?: Field
  pick: (hit: Hit) => void
  close: () => void
  ask: (letter: boolean | 'abstract') => void
}
export function Preparation({ entry, draft, project, edit, initial, pick, close, ask }: Props) {
  const [field, select] = useState<Field>(initial ?? 'abstract')
  const locked = archived(project, entry.id)
  const value = entry.materials?.[field] ?? ''
  const abstract = draft && field === 'abstract' && !value.trim() ? manuscriptAbstract(draft) : ''
  const groups = draft && field === 'review' ? checks(project, draft) : []
  const change = (next: string) =>
    edit((p) => {
      const s = p.submissions.find((x) => x.id === entry.id)
      if (s && !archived(p, s.id)) (s.materials ??= emptyMaterials())[field] = next
    })
  return (
    <Dialog title="投稿材料" onClose={close}>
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
      {groups.length > 0 && (
        <div className="sub-audit">
          {groups.map(({ label, items }) => (
            <details key={label} open={!!items.length}>
              <summary>
                {label} · {items.length} 项待核对
              </summary>
              {items.map((hit, i) => (
                <button
                  key={i}
                  className="list-row"
                  onClick={() => {
                    close()
                    pick(hit)
                  }}
                >
                  <span className="fill cut">{hit.title}</span>
                  <span className="muted">{hit.category}</span>
                </button>
              ))}
            </details>
          ))}
        </div>
      )}
      <textarea
        className="field"
        key={field}
        value={value}
        aria-label={fieldLabels[field] + '内容'}
        rows={10}
        readOnly={locked}
        onChange={(e) => change(e.target.value)}
      />
      {entry.snapshot && !locked && <p className="muted">本轮送审稿已冻结。此处修改仅保留在工作草稿中。</p>}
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
    </Dialog>
  )
}
