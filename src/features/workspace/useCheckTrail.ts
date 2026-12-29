import { useState } from 'react'
import type { Project } from '../../shared/model'
import type { Hit } from './shared'
import { markCheck, checkDestination, type CheckTrail } from './checkTrail'

export type CheckControls = {
  inspect: (hit: Hit, items: Hit[], submissionId?: string) => void
  resume?: CheckTrail
  clear: () => void
}
export type CheckReturn = { label: string; go: () => void }

export function useCheckTrail(p: Project, pick: (hit: Hit) => void) {
  const [trail, remember] = useState<CheckTrail>()
  const [resume, returning] = useState<CheckTrail>()
  const [inline, openInline] = useState(false)
  const controls: CheckControls = {
    inspect(hit, items, id) {
      returning(undefined)
      openInline(!id && p.view !== 'tools')
      remember(markCheck(p, hit, items, id))
      pick(hit)
    },
    resume: resume?.projectId === p.id ? resume : undefined,
    clear: () => returning(undefined),
  }
  const target = trail && p.view === 'write' && p.draftId === trail.draftId && checkDestination(p, trail)
  const back: CheckReturn | undefined =
    target && trail
      ? {
          label: trail.review ? '返回预审' : '返回校验',
          go: () => {
            returning(trail)
            remember(undefined)
            if (!inline) pick(target)
          },
        }
      : undefined
  return { controls, back }
}
