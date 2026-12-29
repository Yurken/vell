import { useState } from 'react'
import type { EditProject } from '../../shared/model'
import { applyRevision, type Revision } from './revision'

export function useRevision(edit: EditProject, review: Revision, close: () => void) {
  const [error, fail] = useState<string>()
  function save(text: string) {
    let issue: string | undefined = '工作区暂不可写，请检查保存状态。'
    edit((p) => {
      issue = applyRevision(p, review, text)
    })
    if (issue) fail(issue)
    else close()
  }
  return { error, save }
}
