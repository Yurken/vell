import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { currentDraft, type Block, type Project, type EditProject, type Source } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { anchorKey } from '../reader/annotations'
import { replaceCitations } from './citationEdit'
import { sourceOptions } from './sourceOptions'

type Props = { project: Project; edit: EditProject; block: Block; close: () => void }
export function CitationDialog({ project, edit, block, close }: Props) {
  const [baseline] = useState(() => structuredClone(block))
  const [query, filter] = useState('')
  const [limit, more] = useState(30)
  const [selection, set] = useState<Source[]>(baseline.extraSources ?? [])
  const [error, fail] = useState('')
  const draft = currentDraft(project)
  const sources = useMemo(() => sourceOptions(project), [project])
  const original = baseline.source && anchorKey(baseline.source)
  const chosen = new Set(selection.map(anchorKey))
  const terms = query.trim().toLocaleLowerCase().split(/\s+/)
  const rows = sources.filter(
    (x) => x.key !== original && !chosen.has(x.key) && terms.every((t) => x.query.includes(t)),
  )
  const changed = JSON.stringify(selection) !== JSON.stringify(baseline.extraSources ?? [])
  function label(s: Source) {
    return (
      (draft.frozenPapers?.find((f) => f.id === s.paperId)?.title ??
        project.papers.find((f) => f.id === s.paperId)?.title ??
        '已移除文献') +
      ' · 第 ' +
      s.page +
      ' 页'
    )
  }
  function save() {
    let done = false
    edit((p) => {
      const d = p.drafts.find((f) => f.id === draft.id)
      done = !!d && replaceCitations(p, d, baseline, selection)
    })
    if (!done) return fail('段落或来源已变更，请重新选择。')
    close()
  }
  return (
    <Dialog title="段落引用" onClose={close}>
      <div className="cut" title={baseline.text}>
        {baseline.text}
      </div>
      {(baseline.source || baseline.web || selection.length > 0) && (
        <div className="scroller citation-list">
          {baseline.source && (
            <div className="row">
              <span className="muted">原出处</span>
              <span className="cut" title={baseline.source.quote}>
                {label(baseline.source)}
              </span>
            </div>
          )}
          {baseline.web && (
            <div className="row">
              <span className="muted">网页</span>
              <span className="cut">{baseline.web.title}</span>
            </div>
          )}
          {selection.map((s, i) => (
            <div key={anchorKey(s)} className="row">
              <div className="fill cut" title={s.quote}>
                {label(s)}
                {s.quote && <span className="muted"> · {s.quote}</span>}
              </div>
              <IconButton
                label={'移除引用 · ' + label(s)}
                onClick={() => set(selection.filter((_, j) => j !== i))}
              >
                <X />
              </IconButton>
            </div>
          ))}
        </div>
      )}
      <input
        data-focus
        className="field"
        type="search"
        aria-label="查找引用"
        placeholder="文献、作者、笔记或原句"
        value={query}
        onChange={(e) => {
          filter(e.target.value)
          more(30)
        }}
      />
      <div className="scroller results citation-results">
        {rows.slice(0, limit).map((x) => (
          <button
            type="button"
            className="list-row"
            key={x.key}
            onClick={() => set([...selection, x.source])}
          >
            <div className="fill cut">
              {x.title}
              {x.clip && (
                <div title={x.clip} className="muted cut">
                  {x.clip}
                </div>
              )}
            </div>
            <span className="muted">{x.kind}</span>
          </button>
        ))}
        {rows.length > limit && (
          <button className="ghost" onClick={() => more(limit + 30)}>
            显示更多
          </button>
        )}
        {!rows.length && (
          <span className="muted">{project.papers.length ? '没有其他匹配的出处' : '项目中还没有 PDF'}</span>
        )}
      </div>
      {error && <span role="alert">{error}</span>}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={!changed} onClick={save}>
          保存引用
        </button>
      </div>
    </Dialog>
  )
}
