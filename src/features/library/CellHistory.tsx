import { anchorKey } from '../reader/annotations'
import type { Paper, Project, Source } from '../../shared/model'
import { changes, evidenceChanged, sameAnchor } from './reviewHistory'
import { CellEvidence } from './CellEvidence'
import type { CellVersion } from './types'

type Props = {
  project: Project
  paper: Paper
  history: CellVersion[]
  base: CellVersion
  focus?: Source
  open: (source: Source) => void
  restore: (index: number) => void
  scope: string
  query: string
  filter: (value: { scope?: string; query?: string }) => void
}

export function CellHistory({
  project,
  paper,
  history,
  base,
  focus,
  open,
  restore,
  scope,
  query,
  filter,
}: Props) {
  const sources = new Map<string, Source>()
  for (const { source } of history) if (source) sources.set(anchorKey(source), source)
  const choices = [...sources.values()]
  const selected = scope.startsWith('source:') ? choices[Number(scope.slice(7))] : undefined
  const search = query.trim().toLowerCase()
  const rows = history
    .map((version, index) => ({ version, index, next: index === 0 ? base : history[index - 1] }))
    .filter(({ version: v, next }) => {
      if (scope === 'address' && !evidenceChanged(v, next)) return false
      if (scope === 'match' && !sameAnchor(v.source, focus ?? base.source)) return false
      if (scope === 'paragraph' && v.paragraph === next.paragraph) return false
      if (selected && !sameAnchor(selected, v.source)) return false
      return (
        !search ||
        [v.text, v.paragraph, v.source?.quote, v.source ? '第 ' + v.source.page + ' 页' : '']
          .join('\n')
          .toLowerCase()
          .includes(search)
      )
    })
  return (
    <>
      <div className="row">
        <input
          type="search"
          className="field fill"
          value={query}
          onChange={(e) => filter({ query: e.target.value })}
          aria-label="搜索修改记录"
          placeholder="查找内容、原句或页码"
        />
        <select
          className="field"
          value={scope}
          aria-label="筛选修改记录"
          onChange={(event) => filter({ scope: event.target.value })}
        >
          <option value="all">全部修改</option>
          <option value="address">依据变更</option>
          <option value="paragraph">综述段落</option>
          {(focus || base.source) && <option value="match">{focus ? '引用的出处' : '当前出处'}</option>}
          {!!choices.length && (
            <optgroup label="历史出处">
              {choices.map((s, i) => (
                <option key={i} value={'source:' + i}>
                  第 {s.page} 页 · {(s.quote || '框选区域').slice(0, 32)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      {!rows.length && <p className="empty">没有匹配的记录</p>}
      <div className="lib-cell-history">
        {rows.map(({ version, index, next }) => {
          const matched = focus && sameAnchor(version.source, focus)
          return (
            <article key={index} data-match={!!matched}>
              <header className="row wrap">
                <span className="fill">
                  {version.modified ? new Date(version.modified).toLocaleString('zh-CN') : '初始记录'}
                </span>
                <button type="button" className="btn" onClick={() => restore(index)}>
                  载入此版本
                </button>
              </header>
              <div className="muted">
                {[
                  matched && '引用出处',
                  version.checked ? '已核对' : '未核对',
                  version.selected && '已选入综述',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              <p>{version.text || '空白'}</p>
              {version.paragraph !== undefined && <p>综述段落 · {version.paragraph || '空白'}</p>}
              {version.source && (
                <CellEvidence project={project} paper={paper} version={version} open={open} />
              )}
              <details>
                <summary>变更 · {changes(version, next).join('、') || '历史记录'}</summary>
                {version.text !== next.text && <p>改为 · {next.text || '空白'}</p>}
                {version.paragraph !== next.paragraph && <p>综述段落 · {next.paragraph ?? '沿用表格内容'}</p>}
                {evidenceChanged(version, next) && (
                  <CellEvidence project={project} paper={paper} version={next} open={open} />
                )}
                {!!version.checked !== !!next.checked && <p>{next.checked ? '已核对原文' : '待核对原文'}</p>}
                {!!version.selected !== !!next.selected && (
                  <p>{next.selected ? '已选入综述' : '已移出综述'}</p>
                )}
              </details>
            </article>
          )
        })}
      </div>
    </>
  )
}
