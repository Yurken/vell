import { useRef, useState } from 'react'
import type { Note, Project } from '../../shared/model'
import { newNote } from '../workspace/shared'
import type { NotesProps } from './shared'
import { anchorAll } from './links'

export function markdownNote(name: string, bytes: ArrayBuffer): Note {
  if (!/\.(md|markdown|mdown|txt)$/i.test(name)) throw new Error('请使用 Markdown 或 TXT 文件。')
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('请将文件另存为 UTF-8。')
  }
  if (text.includes('\0')) throw new Error('无法导入二进制文件。')
  return { ...newNote(text), fileName: name }
}

export function importNotes(p: Project, notes: Note[]) {
  let first = ''
  const fresh: Note[] = []
  for (const note of notes) {
    const duplicate = (item: Note) => item.fileName === note.fileName && item.text === note.text
    const match = p.notes.find(duplicate) ?? fresh.find(duplicate)
    if (!match) fresh.push(note)
    first ||= (match ?? note).id
  }
  if (fresh.length) {
    anchorAll(p.notes)
    p.notes.unshift(...fresh)
    anchorAll(p.notes)
  }
  const count = fresh.length
  p.noteFilter = ''

  return { first, count }
}
export function useMarkdownFiles(
  { edit, notify }: Pick<NotesProps, 'edit' | 'notify'>,
  select: (id: string) => void,
) {
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  async function read(files: File[]) {
    if (busy || !files.length) return
    if (files.reduce((n, f) => n + f.size, 0) > 8 * 1024 * 1024) {
      notify('单次最多导入 8 MiB 笔记，请分批导入。')
      return
    }
    setBusy(true)
    const notes: Note[] = [],
      errors: string[] = []
    for (const file of files) {
      try {
        notes.push(markdownNote(file.name, await file.arrayBuffer()))
      } catch (e) {
        errors.push(file.name + ' · ' + (e instanceof Error ? e.message : '读取失败'))
      }
    }
    let count = 0,
      first = ''
    if (notes.length)
      edit((p) => {
        ;({ first, count } = importNotes(p, notes))
      })
    if (first) select(first)
    notify(
      [
        count ? '已导入 ' + count + ' 条笔记' : '',
        notes.length > count ? '跳过 ' + (notes.length - count) + ' 条重复笔记' : '',
        errors.length ? errors.length + ' 条失败　' + errors[0] : '',
      ]
        .filter(Boolean)
        .join(' · '),
    )
    setBusy(false)
  }
  return { input, busy, read }
}
