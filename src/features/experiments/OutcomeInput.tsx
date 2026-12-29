import { lazy, Suspense, useState } from 'react'
import type { Run } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { mergeReadings } from './outcome'
import type { RunInput } from './shared'

const OutcomeImport = lazy(() =>
  import('./OutcomeImport').then(({ OutcomeImport }) => ({ default: OutcomeImport })),
)
type Props = { plan: Run; run: RunInput; change: (row: RunInput) => void }

export function OutcomeInput({ plan, run, change }: Props) {
  const [review, compare] = useState<ReturnType<typeof mergeReadings>>()
  function apply(patch: Partial<RunInput>) {
    const merged = mergeReadings(run, patch)
    if (merged.replaced.length) compare(merged)
    else change(merged.next)
  }
  return (
    <>
      <div className="row wrap">
        <span className="fill cut" title={plan.name}>
          计划 · {plan.name}
        </span>
        {run.status === '已记录' && (
          <Suspense fallback={null}>
            <OutcomeImport onApply={apply} />
          </Suspense>
        )}
      </div>
      {(!!plan.result.trim() || plan.sampleCount !== undefined) && (
        <details>
          <summary>计划值</summary>
          {plan.result.trim() && <p className="quote">{plan.result}</p>}
          {plan.sampleCount !== undefined && <span className="muted">计划样本数 · {plan.sampleCount}</span>}
        </details>
      )}
      {review && (
        <Dialog title="替换已填写的内容？" onClose={() => compare(undefined)}>
          <p>{review.replaced.join('、')}</p>
          <div className="exp-table-wrap">
            <table className="exp-table exp-replacements" aria-label="字段变更">
              <thead>
                <tr>
                  <th scope="col">字段</th>
                  <th scope="col">当前值</th>
                  <th scope="col">表中值</th>
                </tr>
              </thead>
              <tbody>
                {review.changes.map(({ label, before, after }) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{before || <span className="muted">未填写</span>}</td>
                    <td>{after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="actions">
            <button type="button" data-focus className="btn" onClick={() => compare(undefined)}>
              保留原值
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                change(review.next)
                compare(undefined)
              }}
            >
              替换所选字段
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
