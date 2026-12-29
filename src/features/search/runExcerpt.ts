import type { Run } from '../../shared/model'
import { hasResult } from '../experiments/comparisonData'
import { sections } from './sections'

export function runExcerptText(run: Run) {
  return [run.name, run.status, run.result, run.status === '失败' && run.failure].filter(Boolean).join('\n')
}

// A hybrid hit can consist entirely of a long experiment title. A fragment is
// citable only when it actually intersects a recorded measurement.
export function measuredFragment(run: Run, id: string, text: string) {
  if (!hasResult(run)) return false
  const all = runExcerptText(run)
  const resultStart = all.length - run.result.length
  const section = sections(all).find(({ start }) => id === 'run:' + run.id + ':' + start)
  return (
    !!section &&
    section.end > resultStart &&
    text === all.slice(section.start, section.end) &&
    hasResult({ result: all.slice(Math.max(section.start, resultStart), section.end) })
  )
}
