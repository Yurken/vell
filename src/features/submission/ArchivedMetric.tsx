import type { MetricRecord } from '../experiments/metricMath'
import { validMetricSummary } from '../experiments/metricValidation'
import { metricReplyText } from './metricReply'

export default function ArchivedMetric({ report }: { report: MetricRecord }) {
  if (!validMetricSummary(report)) return null
  const summary = metricReplyText(report, { calculation: false, samples: false })
  if (!summary) return null
  const details = metricReplyText(report, { calculation: true, samples: true })
  return (
    <details className="sub-compare">
      <summary>归档时的指标汇总</summary>
      <p className="quote">{details || summary}</p>
    </details>
  )
}
