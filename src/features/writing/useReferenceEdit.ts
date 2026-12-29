import { useMemo, useState } from 'react'
import type { Project } from '../../shared/model'
import { bibliographyForm, bibliographyValue, type BibliographicForm } from '../library/bibliographicForm'
import { workspaceStore as store } from '../workspace/useWorkspace'
import { referenceProblem, saveReference, type ReferenceEdit } from './draftReference'

export function useReferenceEdit(project: Project, base: ReferenceEdit, done: () => void) {
  const [initial] = useState(() => bibliographyForm(base.reference))
  const [form, set] = useState(initial)
  const [failure, fail] = useState('')
  const paired = base.live
  const proposals = useMemo(() => {
    if (!paired) return []
    const live = bibliographyForm(paired)
    return (Object.keys(live) as (keyof BibliographicForm)[]).flatMap((key) =>
      live[key].trim() && live[key] !== form[key] ? [{ key, value: live[key], from: '文献库' }] : [],
    )
  }, [form, paired])
  const next = useMemo(() => ({ id: base.reference.id, ...bibliographyValue(form) }), [form, base])
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const problem = useMemo(
    () => (dirty ? referenceProblem(project, base, next) : ''),
    [project, base, dirty, next],
  )
  function update(patch: Partial<BibliographicForm>) {
    set((previous) => ({ ...previous, ...patch }))
    fail('')
  }
  const valid = dirty && !problem && !!next.title
  function save() {
    if (!valid) return
    const current = store.get()
    if (current.status === 'error' || current.status === 'conflict') return fail('请先处理工作区的保存问题。')
    const stale = '文稿或书目已变更，请重新核对。'
    if (current.data?.active !== base.projectId) return fail(stale)
    const latest = current.data.projects.find((p) => p.id === base.projectId)
    if (!latest || referenceProblem(latest, base, next)) return fail(stale)
    let saved = false
    store.editProject(base.projectId, (p) => {
      saved = saveReference(p, base, next)
    })
    if (!saved) return fail(stale)
    done()
  }
  return {
    initial,
    form,
    proposals,
    dirty,
    update,
    save,
    valid,
    error: failure || (problem === '书目未修改。' ? '' : problem),
  }
}
