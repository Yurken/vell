import { useEffect, useRef, useState } from 'react'
import type { Project } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { replyKey } from './replyOrigin'

export function useReplyPreview(state: string, baseline: string | undefined) {
  const [initial] = useState(state)
  const [check, setCheck] = useState<{ state: string; current: boolean }>()
  const [approved, accept] = useState<string>()
  useEffect(() => {
    if (baseline === undefined) return
    let active = true
    void replyKey(state).then((key) => {
      if (active) setCheck({ state, current: !!key && key === baseline })
    })
    return () => {
      active = false
    }
  }, [state, baseline])
  const checking = baseline !== undefined && check?.state !== state
  const changed = !checking && (initial !== state || (baseline !== undefined && !check?.current))
  return {
    checking,
    changed,
    approved: approved === state,
    approve: (checked: boolean) => accept(checked ? state : undefined),
  }
}

export function focusReplyField(destination: NonNullable<Project['review']>) {
  if (document.querySelector('dialog[open]')) return
  const field = document.querySelector<HTMLTextAreaElement>('.sub-reviews [data-reply-comment]')
  if (
    !field ||
    field.dataset.replyEntry !== destination.submissionId ||
    field.dataset.replyComment !== destination.commentId
  )
    return
  field.focus({ preventScroll: true })
  field.setSelectionRange(field.value.length, field.value.length)
  field.scrollIntoView({ block: 'nearest' })
}

export function useReplyJump(project: Project, pick: (hit: Hit) => void) {
  const pending = useRef<Project['review']>(undefined)
  useEffect(() => {
    const destination = pending.current
    if (!destination) return
    pending.current = undefined
    if (project.view === 'submission') focusReplyField(destination)
  }, [project.review, project.view])
  return (hit: Hit) => {
    pending.current = hit.review
    pick(hit)
  }
}
