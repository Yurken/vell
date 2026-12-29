import { useState } from 'react'
import type { Project, EditProject } from '../../shared/model'
import { focusReplyField } from './useReplyPreview'
import {
  confirmMetric,
  metricContext,
  metricProposal,
  type MetricSelection,
  type MetricChoice,
} from './metricReviewProposal'

export function useMetricReply(
  project: Project,
  selection: MetricSelection,
  edit: EditProject,
  done: () => void,
) {
  const [context] = useState(() => metricContext(project, selection))
  const [choice, change] = useState<MetricChoice>({
    version: context?.live ? 'live' : 'sent',
    calculation: false,
    samples: false,
  })
  const [approved, approve] = useState(false)
  const [failed, fail] = useState(false)
  const proposal = context && metricProposal(context, choice)
  const disabled = !proposal?.addition || failed || !!(proposal.issues.length && !approved)
  function choose(next: MetricChoice) {
    change(next)
    approve(false)
  }
  function save() {
    if (disabled || !proposal) return
    let ok = false
    edit((p) => {
      ok = confirmMetric(p, selection, choice, proposal.key, approved)
    })
    if (!ok) return fail(true)
    done()
    requestAnimationFrame(() => focusReplyField(selection.target))
  }
  return { context, proposal, approved, approve, failed, disabled, save, choice, choose }
}
