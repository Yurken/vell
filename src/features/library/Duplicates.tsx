import { useMemo, useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import { paperTab } from '../../shared/model'
import { accessLabel, hasPdf, type Entry } from './records'
import { Decisions } from './MergeFields'
import type { LibraryProps } from './shared'
import { duplicates, linked, linkPapers, mergeBlocker, unlinkPapers } from './merge'

type Controls = Pick<LibraryProps, 'project' | 'edit' | 'notify' | 'go'> & { close: () => void }
type PairProps = Controls & { items: Entry[] }
function describe(item: Entry) {
  return [
    item.title,
    ...(hasPdf(item) ? [item.fileName, item.id.slice(0, 8)] : [accessLabel(item)]),
    item.year,
    item.authors,
  ]
    .filter(Boolean)
    .join(' · ')
}

function Pair({ items, ...controls }: PairProps) {
  const { project, edit, go, close, notify } = controls
  const [ids, setIds] = useState([items[0].id, items[1].id])
  const [a, b] = ids.map((id) => items.find((t) => t.id === id)!)
  const associated = linked(project, a.id, b.id)
  const versions = hasPdf(a) && hasPdf(b)
  function link() {
    edit((p) => {
      if (associated) unlinkPapers(p, a.id, b.id)
      else linkPapers(p, a.id, b.id)
    })
    notify(associated ? '已解除关联' : '已关联两个版本')
    close()
  }
  return (
    <>
      <div className="lib-pair">
        {[a, b].map((entry, i) => (
          <div className="stack" key={i}>
            {items.length > 2 ? (
              <select
                className="field"
                aria-label={'第 ' + (i + 1) + ' 条书目'}
                value={entry.id}
                onChange={(e) => setIds(ids.map((id, n) => (n === i ? e.target.value : id)))}
              >
                {items.map((item) => (
                  <option key={item.id} value={item.id} disabled={item.id === ids[1 - i]}>
                    {describe(item)}
                  </option>
                ))}
              </select>
            ) : (
              <strong className="lib-title">{entry.title}</strong>
            )}
            {hasPdf(entry) && (
              <>
                <span className="lib-meta">
                  {[entry.fileName, entry.year, entry.id.slice(0, 8)].filter(Boolean).join(' · ')}
                </span>
                <button
                  className="link"
                  onClick={() => {
                    close()
                    go(paperTab(entry.id))
                  }}
                >
                  打开第 {i + 1} 份 PDF
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      {versions ? (
        <>
          <p className="lib-meta">{mergeBlocker(a, b)}</p>
          <div className="actions">
            <button className="btn" onClick={close}>
              取消
            </button>
            <button className="btn primary" onClick={link}>
              {associated ? '解除关联' : '关联版本'}
            </button>
          </div>
        </>
      ) : (
        <Decisions key={JSON.stringify(ids)} a={a} b={b} {...controls} />
      )}
    </>
  )
}

export function Duplicates({ items, ...controls }: PairProps) {
  const [group, setGroup] = useState<{ basis: string; items: Entry[] }>()
  const groups = useMemo(() => duplicates(items), [items])
  const { close, project } = controls
  if (group)
    return (
      <TaskPanel placement="wide" title={group.basis || '关联版本'} onClose={() => setGroup(undefined)}>
        <Pair items={group.items} {...controls} />
      </TaskPanel>
    )
  return (
    <TaskPanel placement="wide" title="文献查重" onClose={close}>
      <div className="lib-duplicates">
        {groups.length === 0 && <div className="empty">未发现重复的 DOI 或同年同名文献</div>}
        {groups.map(({ basis, items }) => (
          <button key={basis} className="list-row" onClick={() => setGroup({ basis, items })}>
            <span className="fill">
              <span className="cut">{items[0].title}</span>
              <span className="lib-meta cut">{basis}</span>
            </span>
            <span className="muted">
              {items.length === 2 && linked(project, items[0].id, items[1].id)
                ? '已关联'
                : items.length + ' 条'}
            </span>
          </button>
        ))}
      </div>
      <div className="row">
        {project.papers.length > 1 && (
          <button className="btn" onClick={() => setGroup({ basis: '', items: project.papers })}>
            管理 PDF 版本
          </button>
        )}
        <div className="fill" />
        <button className="btn primary" onClick={close}>
          完成
        </button>
      </div>
    </TaskPanel>
  )
}
