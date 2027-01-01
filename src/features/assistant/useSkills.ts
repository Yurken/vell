import { useLayoutEffect, useRef, useState } from 'react'
import type { Project, Workspace } from '../../shared/model'
import type { Assistant } from './useAssistant'
import { skillList, type Skill } from './skills'
import { memoryWiki } from './memoryWiki'

type Held = { skillSession: number; id: string; scope: Skill['scope']; session: string; lastId?: string }

export function useSkills(project: Project, workspace: Workspace, assistant: Assistant) {
  const [menu, setMenu] = useState<'choose' | 'repeat' | 'wiki'>()
  const [held, setHeld] = useState<Held>()
  const { questionInput } = assistant
  const selection = useRef<Parameters<HTMLTextAreaElement['setSelectionRange']> | undefined>(undefined)
  function choose() {
    const input = questionInput.current
    if (input) selection.current = [input.selectionStart, input.selectionEnd, input.selectionDirection]
    setMenu('choose')
  }
  useLayoutEffect(() => {
    // Chromium can restore focus without an editable caret when the dialog unmounts.
    if (menu || !selection.current) return
    const input = questionInput.current
    if (input && input.ownerDocument.activeElement === input) input.setSelectionRange(...selection.current)
    selection.current = undefined
  }, [menu, questionInput])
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
  function apply(text: string, item: Skill, again: boolean, execute: boolean) {
    if (item.template === memoryWiki) {
      // Project-wide work needs a fresh draft, never the prior selection or its grants.
      selection.current = undefined
      setMenu(undefined)
      assistant.transfer.prepareSkill(text)
      return
    }
    const { prompt } = assistant
    const next = prompt.trim() ? prompt.trimEnd() + '\n\n' + text : text
    if (execute) {
      selection.current = undefined
      void assistant.send(next)
    } else {
      selection.current = [next.length, next.length]
      assistant.setPrompt(next)
    }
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
  const current: Skill | undefined =
    menu === 'wiki' ? { template: memoryWiki, scope: '内置' } : menu === 'repeat' ? active : undefined
  return { active, current, menu, setMenu, choose, apply, promptAgain, release: () => setHeld(undefined) }
}
