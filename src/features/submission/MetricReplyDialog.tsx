import type { Project, EditProject, Source } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { displayValue } from '../experiments/metricMath'
import MetricDetails from '../experiments/MetricDetails'
import { canExpandMetric } from './metricReply'
import type { MetricSelection, MetricContext } from './metricReviewProposal'
import { useMetricReply } from './useMetricReply'
import './reviewMetric.css'

type Props = {
  project: Project
  selection: MetricSelection
  edit: EditProject
  openSource: (source: Source) => void
  cancel: () => void
  done: () => void
}
function value(item: MetricContext['live']) {
  return item ? displayValue(item.report, item.report.unit) + ' · ' + item.report.rule : '无汇总'
}

export default function MetricReplyDialog({ project, selection, edit, openSource, cancel, done }: Props) {
  const { context, proposal, approved, approve, failed, disabled, save, choice, choose } = useMetricReply(
    project,
    selection,
    edit,
    done,
  )
  if (!context || !proposal)
    return (
      <TaskPanel title="引用指标汇总" onClose={cancel}>
        <span className="red" role="alert">
          意见已变化或汇总无法核验，请重新选择段落。
        </span>
      </TaskPanel>
    )
  const { report, text } = proposal.selected
  const { live, sent, comment, position } = context
  const weighted = report.rule === '按样本数加权平均'
  const includeWeights = choice.calculation && weighted
  const hasCounts = report.rows.some((row) => !row.reason && row.sampleCount !== undefined)
  const changes = [
    comment.blockId !== selection.blockId &&
      (comment.blockId ? '更换关联段落为' : '关联') + '第 ' + position + ' 段',
    comment.resolved && '意见改为待回复',
  ].filter(Boolean)
  const formula = canExpandMetric(report, { calculation: true, samples: choice.samples })
  const samples = canExpandMetric(report, { ...choice, samples: true })
  return (
    <TaskPanel placement="wide" title="引用指标汇总" onClose={cancel}>
      <div className="sub-metric-body scroller">
        <blockquote className="sub-text">{comment.text}</blockquote>
        <div className="sub-metric-comparison">
          <span>本稿汇总</span>
          <strong>{value(live)}</strong>
          {context.sentText !== undefined && (
            <>
              <span>送审汇总</span>
              <strong>{value(sent)}</strong>
            </>
          )}
        </div>
        {live && sent && context.differs && (
          <div className="row wrap">
            <label htmlFor="sub-metric-basis">引用依据</label>
            <select
              className="field fill"
              id="sub-metric-basis"
              value={choice.version}
              onChange={(e) =>
                choose({
                  version: e.target.value === 'sent' ? 'sent' : 'live',
                  calculation: false,
                  samples: false,
                })
              }
            >
              <option value="live">当前文稿</option>
              <option value="sent">送审稿</option>
            </select>
          </div>
        )}
        <MetricDetails project={project} report={report} text={text} openSource={openSource} />
        {!!proposal.issues.length && (
          <div className="sub-metric-issues">
            {proposal.issues.map((issue) => (
              <span key={String(issue)} className="red">
                {issue}
              </span>
            ))}
            {live?.edited && <p className="quote">当前正文 · {context.currentText}</p>}
            {sent?.edited && <p className="quote">送审原文 · {context.sentText}</p>}
          </div>
        )}
      </div>
      <div className="row wrap">
        <label className="row">
          <input
            type="checkbox"
            aria-label="计算过程"
            checked={choice.calculation}
            disabled={!choice.calculation && !formula}
            onChange={(e) => choose({ ...choice, calculation: e.target.checked })}
          />
          {weighted ? '计算过程（含样本数）' : '计算过程'}
        </label>
        {hasCounts && (
          <label className="row">
            <input
              type="checkbox"
              aria-label="每次样本数"
              checked={includeWeights || choice.samples}
              disabled={includeWeights || (!choice.samples && !samples)}
              onChange={(e) => choose({ ...choice, samples: e.target.checked })}
            />
            每次样本数
          </label>
        )}
      </div>
      {proposal.text && (!formula || (!samples && hasCounts)) && (
        <span className="hint">明细过长，部分选项不可用。</span>
      )}
      {proposal.addition ? (
        <section className="sub-metric-addition scroller" aria-label="追加预览">
          {proposal.addition}
        </section>
      ) : (
        <span role="status" className="hint">
          {proposal.text ? '回复中已有这段汇总。' : '请先核对指标名称、单位和计算记录。'}
        </span>
      )}
      {!!proposal.issues.length && (
        <label className="row">
          <input type="checkbox" checked={approved} onChange={(e) => approve(e.target.checked)} />
          已核对差异
        </label>
      )}
      {failed ? (
        <span role="alert" className="red">
          意见或汇总依据已变化，请重新核对。
        </span>
      ) : (
        !!changes.length && <span className="muted">{changes.join('，')}</span>
      )}
      <div className="actions">
        <button className="btn" onClick={cancel}>
          取消
        </button>
        <button className="btn primary" onClick={save} disabled={disabled}>
          追加到回复
        </button>
      </div>
    </TaskPanel>
  )
}
