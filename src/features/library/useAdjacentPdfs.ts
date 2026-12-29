import { useLayoutEffect, useRef, useState } from 'react'
import { checkedId, importOne } from '../workspace/original'
import { adjacentPdfs, attachAdjacent, checkAdjacent, type ConfirmedPdf, type PdfBatch } from './pdfMatches'
import type { ImportRow } from './records'
import type { LibraryProps } from './shared'

export type AdjacentProps = Pick<LibraryProps, 'project' | 'edit' | 'notify'> &
  Pick<PdfBatch, 'target' | 'records'> & {
    rows: ImportRow[]
    added: ImportRow[]
    close: (linked?: boolean) => void
  }

export function useAdjacentPdfs({
  project,
  records,
  target,
  rows,
  added,
  edit,
  notify,
  close,
}: AdjacentProps) {
  const [batch] = useState<PdfBatch>(() => ({ projectId: project.id, records, target }))
  const [preview, setPreview] = useState<ReturnType<typeof adjacentPdfs>>()
  const [selected, setSelected] = useState(new Set<number>())
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const [page, setPage] = useState(0)
  const mounted = useRef(false)
  const running = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  function show(files: FileList | null) {
    if (!files?.length || running.current) return
    setPage(0)
    setSelected(new Set())
    setError('')
    setPreview(adjacentPdfs(rows, added, Array.from(files)))
  }
  function toggle(index: number) {
    const next = new Set(selected)
    if (!next.delete(index)) next.add(index)
    setSelected(next)
  }
  const matches = preview?.matches ?? []
  const all = !!matches.length && selected.size === matches.length
  async function attach() {
    if (running.current || !selected.size) return
    const chosen = matches.filter((match) => selected.has(match.index))
    if (!chosen.length) return
    running.current = true
    setError('')
    let current = ''
    try {
      const confirmed: ConfirmedPdf[] = []
      for (const match of chosen) {
        current = match.file.name
        setProgress('正在校验 · ' + (confirmed.length + 1) + ' / ' + chosen.length)
        if (match.file.size > 128 * 1024 * 1024) throw Error('单份 PDF 不能超过 128 MiB。')
        const id = await checkedId(new Uint8Array(await match.file.arrayBuffer()), match.file.size)
        if (!mounted.current) return
        confirmed.push({ ...match, id })
      }
      current = ''
      const problem = checkAdjacent(project, batch, confirmed)
      if (problem) throw Error(problem)
      for (const [i, { id, file }] of confirmed.entries()) {
        current = file.name
        setProgress('正在保存 · ' + (i + 1) + ' / ' + confirmed.length)
        await importOne(file, id)
        if (!mounted.current) return
      }
      current = ''
      let issue = '项目已变更，请重新选择。'
      edit((p) => {
        issue = attachAdjacent(p, batch, confirmed)
      })
      if (issue) throw Error(issue)
      notify('已关联 ' + confirmed.length + ' 份 PDF')
      close(true)
    } catch (reason) {
      if (mounted.current)
        setError(
          (current ? current + ' · ' : '') +
            (reason instanceof Error ? reason.message : '无法读取 PDF，请重新选择。'),
        )
    } finally {
      running.current = false
      if (mounted.current) setProgress('')
    }
  }
  return {
    show,
    preview,
    matches,
    selected,
    toggle,
    all,
    error,
    progress,
    page,
    setPage,
    attach,
    selectAll: () => setSelected(new Set(all ? [] : matches.map((match) => match.index))),
    cancel: () => {
      if (!running.current) close()
    },
  }
}
