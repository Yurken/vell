import { useState } from 'react'
import type { Draft, EditProject, Project } from '../../shared/model'
import { acceptTex, reviewTex, type TexReview } from './texChanges'

export type TexProps = { project: Project; draft: Draft; edit: EditProject; done: (id: string) => void }

export function useTexChanges({ project, draft, edit, done }: TexProps) {
  const [review, setReview] = useState<TexReview>()
  const [selected, setSelected] = useState(new Set<string>())
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  async function read(file?: File) {
    if (!file || busy) return
    setReview(undefined)
    setSelected(new Set())
    fail('')
    if (!/\.tex$/i.test(file.name) || file.size > 4 * 1024 * 1024)
      return fail('请选择不超过 4 MiB 的 TeX 源稿。')
    wait(true)
    try {
      const text = await file.text().catch(() => {
        throw Error('源稿未能读取，请重新选择。')
      })
      setReview(reviewTex(project, draft, text))
    } catch (e) {
      fail(e instanceof Error ? e.message : '源稿无法识别。')
    } finally {
      wait(false)
    }
  }
  function toggle(id: string) {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }
  function save() {
    if (!review || !selected.size) return
    let id: string | undefined
    edit((p) => {
      id = acceptTex(p, review, selected)
    })
    if (id) done(id)
    else fail('文稿已变化，请重新核对。')
  }
  return { review, selected, toggle, read, save, error, busy }
}
