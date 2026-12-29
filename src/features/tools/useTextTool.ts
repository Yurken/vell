import { useMemo, useState } from 'react'
import type { ToolProps } from './Tools'
import { cleanMarkdown } from './cleanMarkdown'
import {
  chooseTarget,
  copyEvidence,
  resolveTarget,
  textChoices,
  translationInput,
  updateText,
  type TextTarget,
} from './textTargets'

export type TextProps = Pick<ToolProps, 'project' | 'edit' | 'prepare' | 'pick' | 'newNote' | 'notify'> & {
  mode: 'translation' | 'markdown'
  close: () => void
}
type Input = { text: string; target?: TextTarget; value: string }
// A handoff can be declined if there is already a question in the assistant.
// Keep only the typed text in this window, never a permission or a write target.
let previous: { projectId: string; session: string; text: string } | undefined

export function useTextTool({ project, edit, pick, newNote, notify, prepare, mode, close }: TextProps) {
  const [input, set] = useState<Input>({ text: '', value: '' })
  const [pending, ask] = useState<Input>()
  const [failed, fail] = useState(false)
  const [saved, hold] = useState(() =>
    mode === 'translation' && previous?.projectId === project.id && previous.session === project.sessionId
      ? previous.text
      : undefined,
  )
  const [copyIndex, selectCopy] = useState('')
  const { text, target, value } = input
  const choices = useMemo(() => textChoices(project), [project])
  const entry = target && resolveTarget(project, target)
  const stale = failed || (!!target && !entry)
  const dirty = !!text && text !== (target?.baseline ?? '')
  const cleaned = mode === 'markdown' ? cleanMarkdown(text) : ''
  const evidence = copyEvidence(entry)
  const anchors = [...(evidence.source ? [evidence.source] : []), ...(evidence.extraSources ?? [])]
  const copyReady = anchors.length < 2 || copyIndex !== ''
  function replace(next: Input) {
    set(next)
    ask(undefined)
    fail(false)
    selectCopy('')
  }
  function choose(key: string) {
    const item = choices.find((x) => x.value === key)
    const next = item && chooseTarget(project, item)
    const state = { value: key, text: next?.baseline ?? '', target: next }
    if (dirty) ask(state)
    else replace(state)
  }
  function forget() {
    if (previous?.projectId === project.id) previous = undefined
    hold(undefined)
  }
  function restore() {
    if (!saved) return
    replace({ text: saved, value: '' })
    forget()
  }
  function translate() {
    const request = translationInput(project, target, text)
    if (!request || stale) return
    if (dirty) previous = { projectId: project.id, session: project.sessionId, text }
    close()
    prepare(request)
  }
  function save() {
    if (!target || stale || !cleaned.trim()) return
    let result: ReturnType<typeof updateText>
    edit((p) => {
      result = updateText(p, target, cleaned)
    })
    if (!result) return fail(true)
    close()
    pick(result)
    notify(target.draftId ? '已更新原段落' : '已更新原笔记')
  }
  function saveCopy() {
    if (!cleaned.trim() || !copyReady) return
    const source = anchors[Number(copyIndex || '0')]
    close()
    newNote(cleaned, source, evidence.web)
  }
  return {
    choices,
    text,
    dirty,
    target,
    value,
    stale,
    choose,
    saved,
    restore,
    forget,
    pending,
    change: (text: string) => set({ ...input, text }),
    cancelChange: () => ask(undefined),
    confirmChange: () => pending && replace(pending),
    translate,
    cleaned,
    save,
    saveCopy,
    copyReady,
    anchors,
    copyIndex,
    selectCopy,
  }
}
