import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { currentDraft, type Project, type EditProject, type Prepare, type Source } from '../../shared/model'
import { reviewRequest, reviewRows, type ReviewRow } from './reviewFindings'
import { CitationActions } from './CheckItem'
import { ReviewExcerpts } from './ReviewExcerpts'
import type { NumericSpan } from './citationNumbers'
import './citationReview.css'

type Props = {
  project: Project
  edit: EditProject
  prepare: Prepare
  locate?: (source: Source) => void
  jump: (id: string, span?: NumericSpan) => void
}
export function CitationReview(props: Props) {
  const { project } = props
  const rows = useMemo(
    () =>
      reviewRows(project).map((row) =>
        row.evidence.some((e) => e.repair?.metadata)
          ? { ...row, issues: [...row.issues, '书目信息不全'] }
          : row,
      ),
    [project],
  )
  const pending = rows.filter((row) => row.issues.length)
  const [all, includeAll] = useState(!pending.length)
  const [chosen, select] = useState(currentDraft(project).cursor?.blockId)
  const [repair, recovered] = useState<{ index: number; choice: number; blockId: string }>()
  const index = useRef<HTMLDivElement>(null)
  const visible = all ? rows : pending
  const current =
    visible.find((row) => row.block.id === chosen) ??
    visible[Math.min(repair?.index ?? 0, visible.length - 1)]
  useLayoutEffect(() => {
    if (!repair) return
    const pane = index.current
    const choices = pane?.parentElement?.querySelectorAll<HTMLElement>('.cr-repairs')
    for (const group of choices ?? []) {
      if (group.dataset.block === repair.blockId && Number(group.dataset.choice) < repair.choice) continue
      const next = group.querySelector('button')
      if (next) {
        next.focus()
        return
      }
    }
    const target =
      pane?.querySelector<HTMLButtonElement>('[aria-current="true"]') ?? pane?.querySelector('button')
    target?.focus()
  }, [repair])
  if (!rows.length) return <p className="muted">文稿还没有正文</p>
  return (
    <div className="cr-review">
      <div className="cr-index" ref={index}>
        <div className="row">
          <button className="ghost" aria-pressed={!all} onClick={() => includeAll(false)}>
            待核对 · {pending.length}
          </button>
          <button className="ghost" aria-pressed={all} onClick={() => includeAll(true)}>
            全部 · {rows.length}
          </button>
        </div>
        <div className="scroller">
          {visible.map((row) => (
            <button
              className="list-row"
              key={row.block.id}
              aria-current={current?.block.id === row.block.id}
              onClick={() => select(row.block.id)}
            >
              <span className="fill">
                <span className="cut">
                  第 {row.number} 段{row.issues[0] && ' · ' + row.issues[0]}
                </span>
                {row.block.text.trim() && <span className="cut muted">{row.block.text}</span>}
              </span>
            </button>
          ))}
        </div>
      </div>
      {current ? (
        <ReviewParagraph
          key={JSON.stringify([project.id, project.draftId, current.block.id])}
          {...props}
          row={current}
          onRecovered={(choice) => {
            select(current.block.id)
            recovered({ index: visible.indexOf(current), choice, blockId: current.block.id })
          }}
        />
      ) : (
        <span className="muted">未发现需要核对的数值或缺失的来源。</span>
      )}
    </div>
  )
}

type RowProps = Props & { row: ReviewRow; onRecovered: (choice: number) => void }
function ReviewParagraph({ project, edit, prepare, locate, jump, row, onRecovered }: RowProps) {
  const draft = currentDraft(project)
  const { block, issues, evidence, missing } = row
  const hasText = !!block.text.trim()
  const [adding, add] = useState(false)
  const [approvals, check] = useState<{ index: number; value: string }[]>([])
  // Keep a choice only while the visible material and its source are unchanged.
  const valid = approvals.filter(({ index, value }) => JSON.stringify(evidence[index]?.material) === value)
  const selected = valid.map((a) => a.index)
  const move = () => jump(block.id, row.spans[0])
  const flags = issues.filter((x) => x !== '数值待核对')
  return (
    <div className="cr-content">
      <div className="row">
        <strong className="fill">第 {row.number} 段</strong>
        <button className="ghost" onClick={move}>
          定位段落
          <ArrowUpRight />
        </button>
      </div>
      <div className="scroller stack">
        {hasText && <p className="quote">{block.text}</p>}
        {!!flags.length && <div>{flags.join(' · ')}</div>}
        {!!missing.length && (
          <p className="cr-missing">未在所附原句或结果中找到相同数值 · {missing.join('、')}</p>
        )}
        {evidence.map(({ label, material, open, info, repair }, i) => (
          <div className="cr-choice stack" key={repair ? JSON.stringify(repair.source) : i}>
            <div className="row">
              {hasText && material ? (
                <label className="row fill">
                  <input
                    type="checkbox"
                    checked={selected.includes(i)}
                    onChange={(e) =>
                      check(
                        e.target.checked
                          ? [...valid, { index: i, value: JSON.stringify(material) }]
                          : valid.filter((a) => a.index !== i),
                      )
                    }
                  />
                  <span className="cut fill" title={label}>
                    {label}
                  </span>
                </label>
              ) : (
                <span className="cut fill" title={label}>
                  {label}
                </span>
              )}
              {info && <span className="muted">{info}</span>}
              {open && locate && (
                <button className="link" onClick={() => locate(open)}>
                  查看原文
                </button>
              )}
            </div>
            {material && <p className="quote">{material.text}</p>}
            {repair && (
              <div
                className="row wrap cr-repairs"
                role="group"
                aria-label={label}
                data-choice={i}
                data-block={block.id}
              >
                <CitationActions
                  {...repair}
                  project={project}
                  draft={draft}
                  blockId={block.id}
                  onSaved={() => onRecovered(i)}
                />
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="actions">
        <button className="btn" onClick={() => add(true)}>
          补充引用
        </button>
        {hasText && (
          <>
            <span className="fill muted">
              {selected.length ? '正文 + ' + selected.length + ' 项' : '仅正文'}
            </span>
            <button className="btn primary" onClick={() => prepare(reviewRequest(row, selected))}>
              交给 Vell
            </button>
          </>
        )}
      </div>
      {adding && (
        <ReviewExcerpts
          project={project}
          edit={edit}
          block={block}
          close={() => add(false)}
          saved={() => jump(block.id)}
          locate={locate}
        />
      )}
    </div>
  )
}
