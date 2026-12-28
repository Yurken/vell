import { useLayoutEffect, useRef, useState } from 'react'
import type { Attachment, EditProject } from '../../shared/model'
import { importAttachment, saveAttachment, readAttachment } from '../attachments/files'
import { attachmentError, changeAttachment, linkPaper, type libraryAction } from './attachmentLinks'

type Review = { original: Attachment; replacement?: File }
export function useRunAttachments(projectId: string, runId: string, edit?: EditProject) {
  const input = useRef<HTMLInputElement>(null)
  const replace = useRef<Attachment | undefined>(undefined)
  const [review, confirm] = useState<Review>()
  const [busy, wait] = useState('')
  const [issues, report] = useState<string[]>([])
  const active = useRef(false)
  useLayoutEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const target = { projectId, runId }
  function choose(original?: Attachment) {
    if (!input.current || busy || !edit) return
    replace.current = original
    input.current.multiple = !original
    input.current.click()
  }
  function selected(files: File[]) {
    if (!files.length) return
    if (replace.current) confirm({ original: replace.current, replacement: files[0] })
    else void attach(files)
    replace.current = undefined
    if (input.current) input.current.multiple = true
  }

  async function attach(files: File[], previous?: Attachment) {
    if (!edit || busy) return
    report([])
    const errors: string[] = []
    // Decode one file at a time. Never attach a late result after switching experiments.
    for (const [i, file] of files.entries()) {
      wait(files.length > 1 ? '读取附件 ' + (i + 1) + ' / ' + files.length : '正在读取附件…')
      try {
        const next = await importAttachment(file)
        if (!active.current) return
        edit((p) => {
          const issue = changeAttachment(p, target, next, previous)
          if (issue) errors.push(file.name + ' · ' + issue)
        })
      } catch (error) {
        if (!active.current) return
        errors.push(file.name + ' · ' + attachmentError(error, '无法添加，请检查文件。'))
      }
    }
    report(errors)
    wait('')
  }
  function apply() {
    if (!review || !edit || busy) return
    confirm(undefined)
    if (review.replacement) return void attach([review.replacement], review.original)
    let issue = ''
    edit((p) => {
      issue = changeAttachment(p, target, undefined, review.original)
    })
    report(issue ? [issue] : [])
  }

  async function save(file: Attachment) {
    if (busy) return
    report([])
    wait('正在另存附件…')
    try {
      await saveAttachment(file)
    } catch (error) {
      if (active.current) report([attachmentError(error, '无法另存附件，请检查文件与保存位置。')])
    } finally {
      if (active.current) wait('')
    }
  }
  async function library(
    file: Attachment,
    action: ReturnType<typeof libraryAction>,
    open: (id: string) => void,
    page?: number,
  ) {
    if (!action || busy || (!edit && action !== '打开文献')) return
    report([])
    wait('正在核对 PDF…')
    try {
      await readAttachment(file)
      if (!active.current) return
      if (edit) {
        let ok = false
        edit((p) => {
          ok = linkPaper(p, target, file, action, page)
        })
        if (!ok) return report(['附件或文献已变更，请重新打开实验。'])
      }
      open(file.id)
    } catch (error) {
      if (active.current) report([attachmentError(error, '无法读取原件，请重新选择 PDF。')])
    } finally {
      if (active.current) wait('')
    }
  }

  return {
    library,
    input,
    choose,
    selected,
    busy,
    issues,
    review,
    confirm,
    apply,
    save,
    clearIssues: () => report([]),
  }
}
