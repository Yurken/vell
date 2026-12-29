import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { importOne } from '../workspace/usePapers'
import type { LibraryProps } from './shared'
import { availablePdfs, commitPair, type PairRequest, type PdfRef } from './planPair'

export type PairProps = Pick<LibraryProps, 'project' | 'edit' | 'notify'> &
  PairRequest & { onClose: () => void; onPaired?: (id: string) => void; onLinked?: () => void }

export function useAttach(props: PairProps) {
  const { edit, notify, onClose, project, onPaired } = props
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [file, setFile] = useState<File>()
  const [selected, setSelected] = useState<PdfRef>()
  const choices = useMemo(() => availablePdfs(project), [project])
  const active = useRef(false)
  useLayoutEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [project.id])
  function choose(id: string) {
    setError('')
    setSelected(choices.find((f) => f.id === id))
    setFile(undefined)
  }
  async function attach() {
    if (busy || (!file && !selected)) return
    setBusy(true)
    setError('')
    try {
      const target = selected ?? (await importOne(file!))
      if (!active.current) return
      const duplicate = !selected && choices.find((f) => f.id === target.id)
      if (duplicate) {
        choose(duplicate.id)
        setError(
          duplicate.removed ? '该文件已移除。请核对后恢复并关联。' : '项目中已有相同文件。请核对后关联。',
        )
        return
      }
      let problem = '项目已变更，请重新选择。'
      edit((p) => {
        problem = commitPair(p, props, target, selected)
      })
      if (problem) throw Error(problem)
      notify(selected?.removed ? '已恢复并关联全文' : '已关联全文')
      if (onPaired) onPaired(target.id)
      else if (props.onLinked) props.onLinked()
      else onClose()
    } catch (e) {
      if (active.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (active.current) setBusy(false)
    }
  }
  return {
    busy,
    error,
    choices,
    selected,
    file,
    choose,
    attach,
    selectFile: (file?: File) => {
      setFile(file)
      setError('')
    },
  }
}
