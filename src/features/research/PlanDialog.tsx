import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import type { Project, EditProject, Source, PlanItem, PlanVersion } from '../../shared/model'
import { sameSource, savePlan } from './shared'

type Props = { project: Project; edit: EditProject; initial?: PlanItem; source?: Source; onClose: () => void }
export function PlanDialog({ project: p, edit, initial, source, onClose }: Props) {
  const version = initial?.versions[0]
  const [kind, setKind] = useState<PlanItem['kind']>(initial?.kind ?? '假设')
  const [text, setText] = useState(version?.text ?? '')
  const [date, setDate] = useState(initial?.date ?? '')
  const [sources, set] = useState<PlanVersion['sources']>(
    version?.sources ?? (source ? [{ kind: '参考', source }] : []),
  )
  const notes = p.notes.filter((n) => n.source && !sources.some((e) => sameSource(e.source, n.source!)))
  function save() {
    if (!text.trim()) return
    edit((d) => savePlan(d, { kind, date }, { text: text.trim(), created: Date.now(), sources }, initial?.id))
    onClose()
  }
  return (
    <Dialog title={initial ? '修订计划' : '添加计划'} onClose={onClose}>
      <div className="row">
        <label className="fill">
          类型
          <select
            className="field"
            value={kind}
            onChange={(e) => setKind(e.target.value as PlanItem['kind'])}
          >
            {['假设', '开放问题', '任务', '学习路线'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label className="fill">
          截止日期
          <input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <label>
        计划内容
        <textarea
          data-focus
          rows={3}
          className="field"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      {sources.map((s, i) => (
        <div className="row" key={i}>
          <select
            className="field"
            style={{ width: 94 }}
            aria-label="证据关系"
            value={s.kind}
            onChange={(e) =>
              set(sources.map((x, j) => (i === j ? { ...x, kind: e.target.value as typeof s.kind } : x)))
            }
          >
            {['参考', '支持', '反例'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <span className="cut fill" title={s.source.quote}>
            {s.source.quote || '第 ' + s.source.page + ' 页'}
          </span>
          <button className="ghost" onClick={() => set(sources.filter((_, j) => i !== j))}>
            移除
          </button>
        </div>
      ))}
      {!!notes.length && (
        <select
          className="field"
          value=""
          aria-label="关联证据"
          onChange={(e) => {
            const n = notes.find((n) => n.id === e.target.value)
            if (n?.source) set([...sources, { kind: '参考', source: n.source }])
          }}
        >
          <option value="">关联摘录…</option>
          {notes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.text.slice(0, 60)} · 第 {n.source!.page} 页
            </option>
          ))}
        </select>
      )}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button className="btn primary" disabled={!text.trim()} onClick={save}>
          {initial ? '保存修订' : '保存计划'}
        </button>
      </div>
    </Dialog>
  )
}
