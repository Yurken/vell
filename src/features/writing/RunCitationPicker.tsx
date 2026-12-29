import { useMemo, useState } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { currentDraft, type Block, type Project } from '../../shared/model'
import { IconButton } from '../../shared/ui'
import { duplicateRunNames } from '../experiments/runNames'
import { hasResult } from '../experiments/comparisonData'
import { numberTerms } from './citationNumbers'
import { runChoice, runVersionIssue, type RunChanges, type RunChoice } from './runCitations'
import { runIds } from './versionEvidence'
import { runImage } from './figureRules'

type Props = { project: Project; block: Block }
export function CitationKinds({
  experiments,
  select,
}: {
  experiments: boolean
  select: (v: boolean) => void
}) {
  return (
    <div className="segments">
      <button aria-pressed={!experiments} onClick={() => select(false)}>
        文献
      </button>
      <button aria-pressed={experiments} onClick={() => select(true)}>
        实验
      </button>
    </div>
  )
}

export function ExistingRuns({
  project,
  block,
  changes,
  change,
}: Props & { changes: RunChanges; change: (v: RunChanges) => void }) {
  const names = duplicateRunNames(project.runs)
  const draft = currentDraft(project)
  const added = new Set(changes.add.map((item) => item.id))
  return [...runIds(block), ...added].map((id) => {
    const run = project.runs.find((row) => row.id === id)
    const saved = draft.frozenRuns?.find((r) => r.id === id)
    const title = names.get(id) ?? saved?.name ?? run?.name ?? '记录缺失'
    const locked = runImage(block) && block.runId === id
    const removed = changes.remove.includes(id)
    return (
      <div className="row" key={id}>
        <span className="fill cut" title={saved?.result ?? run?.result}>
          {locked ? '图片来源' : '实验'} · {title} · {saved?.result ?? run?.result}
        </span>
        {removed && <span className="muted">待移除</span>}
        {added.has(id) && <span className="muted">待添加</span>}
        {!locked && (
          <IconButton
            label={(removed ? '撤销移除实验 · ' : '移除实验引用 · ') + title}
            onClick={() =>
              change(
                added.has(id)
                  ? { ...changes, add: changes.add.filter((item) => item.id !== id) }
                  : {
                      ...changes,
                      remove: removed
                        ? changes.remove.filter((item) => item !== id)
                        : [...changes.remove, id],
                    },
              )
            }
          >
            {removed ? <RotateCcw /> : <X />}
          </IconButton>
        )}
      </div>
    )
  })
}

function options(project: Project, block: Block) {
  const names = duplicateRunNames(project.runs)
  const cited = new Set(runIds(block))
  const terms = numberTerms(block.text)
  const draft = currentDraft(project)
  return project.runs
    .filter((run) => !cited.has(run.id) && hasResult(run))
    .map((run) => {
      const title = names.get(run.id) ?? run.name
      const match = terms.size && [...numberTerms(run.result).keys()].find((value) => terms.has(value))
      return {
        run,
        title,
        issue: runVersionIssue(draft, run),
        search: (title + ' ' + run.result).toLocaleLowerCase(),
        match: match ? terms.get(match) : undefined,
      }
    })
    .sort((a, b) => Number(!!b.match) - Number(!!a.match))
}

export function RunCitationPicker({
  project,
  block,
  selection,
  change,
}: Props & { selection: RunChoice[]; change: (v: RunChoice[]) => void }) {
  const [query, filter] = useState('')
  const [limit, more] = useState(20)
  const rows = useMemo(() => options(project, block), [project, block])
  const terms = query.trim().toLocaleLowerCase().split(/\s+/)
  const matches = rows.filter(({ search }) => terms.every((t) => search.includes(t)))
  const selected = new Set(selection.map((r) => r.id))
  return (
    <>
      <input
        type="search"
        data-focus
        className="field"
        aria-label="查找实验"
        placeholder="实验名称或结果"
        value={query}
        onChange={(e) => {
          filter(e.target.value)
          more(20)
        }}
      />
      <div className="scroller results stack">
        {matches.slice(0, limit).map(({ run, title, match, issue }) => {
          const checked = selected.has(run.id)
          return (
            <label key={run.id} className="stack">
              <span className="row">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!!issue && !checked}
                  aria-label={'实验 · ' + title}
                  onChange={() =>
                    change(
                      checked ? selection.filter((x) => x.id !== run.id) : [...selection, runChoice(run)],
                    )
                  }
                />
                <span className="cut fill" title={title}>
                  {title}
                </span>
                {match && <span className="muted cut">同含 {match}</span>}
              </span>
              <span className="quote">{run.result}</span>
              {issue && <span className="muted">{issue}</span>}
            </label>
          )
        })}
        {matches.length > limit && (
          <button className="ghost" onClick={() => more(limit + 20)}>
            显示更多
          </button>
        )}
        {!matches.length && (
          <span className="muted">{query ? '没有匹配的实验' : '没有可添加的实验结果'}</span>
        )}
      </div>
    </>
  )
}
