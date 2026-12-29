import { useState } from 'react'
import type { Project, Workspace } from '../../shared/model'
import type { Assistant } from './useAssistant'
import { skillList, type Skill } from './skills'

type Held = { skillSession: number; id: string; scope: Skill['scope']; session: string; lastId?: string }

export function useSkills(project: Project, workspace: Workspace, assistant: Assistant) {
  const [menu, setMenu] = useState<'manage' | 'choose' | 'repeat'>()
  const [held, setHeld] = useState<Held>()
  const last = project.messages.at(-1)
  const active =
    held?.session === project.sessionId && held.skillSession === assistant.skillSession
      ? skillList(project, workspace).find(
          (item) => item.scope === held.scope && item.template.id === held.id && !item.template.disabled,
        )
      : undefined
  function promptAgain() {
    if (!active || held?.lastId === last?.id || last?.question === assistant.prompt.trim()) return false
    setMenu('repeat')
    return true
  }
  function apply(text: string, item: Skill, again: boolean) {
    const { prompt } = assistant
    assistant.setPrompt(prompt.trim() ? prompt.trimEnd() + '\n\n' + text : text)
    setHeld(
      again
        ? {
            skillSession: assistant.skillSession,
            id: item.template.id,
            scope: item.scope,
            session: project.sessionId,
            lastId: last?.id,
          }
        : undefined,
    )
    setMenu(undefined)
    assistant.focusInput()
  }
  return { active, menu, setMenu, apply, promptAgain, release: () => setHeld(undefined) }
}
