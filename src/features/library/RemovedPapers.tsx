import { useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import type { Paper } from '../../shared/model'
import { paperImpact, removePaper, restorePaper } from './removal'
import { keys, groupExcerpts, type LibraryProps } from './shared'
import { topicIndex } from './topics'
import { clearFilters, filterEntries } from './organization'
import { entries } from './records'
import './removal.css'

type Props = Pick<LibraryProps, 'edit' | 'notify' | 'project'> & { close: () => void }

function details(paper: Paper) {
  const count = paper.annotations?.length ?? 0
  const fields = keys.filter((k) => !!paper[k]).length
  return ['第 ' + paper.page + ' 页', count && count + ' 处标注', fields && fields + ' 项对比']
    .filter(Boolean)
    .join(' · ')
}

export function ConfirmRemoval({
  project,
  paper,
  edit,
  notify,
  close,
  back,
  dirty,
}: Props & {
  paper: Paper
  back: () => void
  dirty: boolean
}) {
  const groups = paperImpact(project, paper.id)
  function apply() {
    let removed = false
    edit((p) => {
      removed = removePaper(p, paper.id)
    })
    close()
    notify(removed ? '文献已从当前项目移除' : '文献已变更，请重新选择')
  }
  return (
    <TaskPanel title="从项目移除文献？" onClose={back}>
      <div>
        <strong className="lib-title">{paper.title}</strong>
        <p className="lib-meta">{[paper.fileName, details(paper)].join(' · ')}</p>
      </div>
      <p className="hint">
        <strong>仅从「{project.name}」移除。</strong>PDF、标注和已有引用都会保留，送审稿不变。可从文献库恢复。
      </p>
      {groups.length > 0 && (
        <div className="lib-removal-impact">
          {groups.map(({ label, items }) => (
            <section key={label}>
              <strong>
                {label} · {items.length}
              </strong>
              <ul>
                {items.slice(0, 4).map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
              {items.length > 4 && (
                <details>
                  <summary>其余 {items.length - 4} 条</summary>
                  <ul>
                    {items.slice(4).map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          ))}
        </div>
      )}
      {dirty && <p className="red lib-retention">文献信息尚未保存，移除后将保留上次保存的内容。</p>}
      <div className="actions">
        <button className="btn" onClick={back} data-focus>
          取消
        </button>
        <button className="btn primary" onClick={apply}>
          确认移除
        </button>
      </div>
    </TaskPanel>
  )
}

export function RemovedPapers({ project, edit, notify, close }: Props) {
  const [query, set] = useState('')
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const removed = project.removedPapers ?? []
  const rows = removed.filter(({ paper: p }) => {
    const fields = [p.title, p.fileName, p.year, p.doi, p.authors, p.venue, p.tags, p.bibKey]
      .join(' ')
      .toLowerCase()
    return terms.every((word) => fields.includes(word))
  })
  function restore(id: string) {
    let success = false
    edit((p) => {
      const paper = restorePaper(p, id)
      if (!paper) return
      success = true
      const scoped = filterEntries(p, groupExcerpts(p.notes), topicIndex(p.topics, entries(p)))
      if (!scoped.some((x) => x.id === id)) clearFilters(p)
    })
    close()
    notify(success ? '已恢复文献' : '文献已变更，请重新打开')
  }
  const topics = new Set(project.topics?.map((t) => t.id))
  return (
    <TaskPanel title="已移除文献" onClose={close}>
      <input
        className="field"
        type="search"
        data-focus
        aria-label="搜索已移除文献"
        placeholder="搜索标题、作者或 DOI"
        value={query}
        onChange={(e) => set(e.target.value)}
      />
      <div className="lib-removed">
        {rows.map(({ paper, removed, topicIds }) => {
          const missing = topicIds.filter((id) => !topics.has(id)).length
          return (
            <div className="row" key={paper.id}>
              <div className="fill">
                <strong className="lib-title">{paper.title}</strong>
                <p className="lib-meta">
                  {[paper.authors, paper.year, paper.fileName].filter(Boolean).join(' · ')}
                </p>
                <p className="lib-meta">
                  {details(paper)} · {new Date(removed).toLocaleDateString('zh-CN')} 移除
                </p>
                {!!missing && <p className="lib-meta">{missing} 个原主题已删除</p>}
              </div>
              <button className="btn" onClick={() => restore(paper.id)}>
                恢复
              </button>
            </div>
          )
        })}
        {!rows.length && <p className="empty">未找到文献</p>}
      </div>
    </TaskPanel>
  )
}
