import { useState, type FormEvent } from 'react'
import type { RunInput } from './shared'
import { outcomeIssue } from './outcome'

type Status = NonNullable<RunInput['status']>
export function useRecordDraft(record: RunInput, onSave: (run: RunInput) => void | string) {
  const [run, change] = useState(record)
  const [error, setError] = useState('')
  const [drafts, setDrafts] = useState<Partial<Record<Status, string>>>({})
  function setRun(next: RunInput) {
    setError('')
    change(next)
  }
  function status(next: Status) {
    const current = run.status ?? '已记录'
    setDrafts({ ...drafts, [current]: run.result })
    setRun({ ...run, status: next, result: drafts[next] ?? '' })
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!run.name.trim()) return
    const normalized: RunInput = {
      ...run,
      name: run.name.trim(),
      config: run.config.trim(),
      result: run.result.trim(),
      failure: run.status === '失败' ? run.failure?.trim() : undefined,
    }
    // Keep the original target visible when a legacy planned row is edited in place.
    if (record.status === '计划中' && run.status !== '计划中')
      normalized.expected = record.result.trim() || undefined
    if (run.status === '计划中') delete normalized.expected
    const issue = (run.outcome && outcomeIssue(normalized)) || onSave(normalized)
    if (issue) setError(issue)
  }
  return { run, setRun, status, error, submit }
}
