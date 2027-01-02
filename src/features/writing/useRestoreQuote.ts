import { useLayoutEffect, useState } from 'react'
import type { Paper } from '../../shared/model'
import { useMatrixPage } from '../library/useMatrixPage'
import { sourceAt } from '../reader/shared'
import { workspaceStore } from '../workspace/useWorkspace'
import { applyQuoteRepair, currentQuoteTarget, quoteSelectionIssue, type QuoteTarget } from './quoteRepair'

const noop = () => {}
const stale = '文稿、引用或原件已变化，请关闭后重新核对。'

export function useRestoreQuote(paper: Paper, target: QuoteTarget, bytes: Uint8Array, done: () => void) {
  const [error, fail] = useState('')
  // The shared reader also offers the whole page. Only take an explicit selection.
  const { el, selected, mark, current, message, unlock, pdf, valid } = useMatrixPage(
    { paper, initialPage: target.page, onPage: noop, onStatus: noop },
    bytes,
  )
  const problem =
    message ||
    (unlock
      ? '加密文献暂不支持补选原句。'
      : pdf && !valid
        ? '该页超出原件页数，请核对页码。'
        : current?.error)
  useLayoutEffect(() => {
    const field = el.current
    const owner = field?.closest('.task-panel')
    if (field && owner && document.activeElement?.closest('.task-panel') === owner) field.focus()
  }, [el, current])
  const issue = current && selected ? quoteSelectionIssue(target, current.text, selected) : ''
  function selection() {
    const field = el.current
    if (!field || !current || field.value !== current.text) return null
    const { selectionStart: start, selectionEnd: end } = field
    return start === end ? null : sourceAt(target.paperId, target.page, current.text, { start, end })
  }
  function save() {
    if (problem || error || issue || !current || !selected) return
    const now = selection()
    if (!now || now.start !== selected.start || now.end !== selected.end || now.quote !== selected.quote) {
      mark(now)
      return
    }
    const { data, status } = workspaceStore.get()
    const project = data?.projects.find((p) => p.id === data.active)
    if (!project || !currentQuoteTarget(project, target)) return fail(stale)
    if (status !== 'ready' && status !== 'saving') return fail('工作区暂不可写，请先检查保存状态。')
    let saved = false
    workspaceStore.editProject(project.id, (p) => {
      saved = applyQuoteRepair(p, target, current.text, now)
    })
    if (!saved) return fail(stale)
    done()
  }
  return {
    el,
    selected,
    current,
    problem,
    issue: error || issue,
    select: () => mark(selection()),
    save,
  }
}
