import { useLayoutEffect, useRef, useState } from 'react'
import type { EditProject } from '../../shared/model'
import { conditionReply, confirmConditions, type ConditionSelection } from './conditionReply'
import type { ConditionKey } from './reviewConditions'
import { focusReplyField } from './useReplyPreview'
import type { Comment } from './shared'

export function useConditionReply(
  selection: ConditionSelection,
  comment: Comment,
  edit: EditProject,
  done: () => void,
) {
  const [initial] = useState(comment)
  const [selected, choose] = useState<ConditionKey[]>([])
  const [error, fail] = useState(false)
  const reply = conditionReply(initial.reply, selection.run, selected)
  const added = reply.slice(initial.reply.length)
  const preview = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const node = preview.current
    if (node) node.scrollTop = node.scrollHeight
  }, [added])

  function save() {
    let saved = false
    edit((p) => {
      saved = confirmConditions(p, selection, selected)
    })
    if (!saved) return fail(true)
    done()
    requestAnimationFrame(() => focusReplyField(selection.target))
  }

  return { initial, selected, choose, error, preview, added, save }
}
