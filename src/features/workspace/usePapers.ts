import { restorePaper } from '../library/removal'
import { useEffect, useState, useRef } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { open } from '@tauri-apps/plugin-dialog'
import { database } from './storage'
import { createPaper } from './shared'
import { paperTab, type EditProject, type Project, type Go } from '../../shared/model'

type Import = { id: string; name: string; size: number }
export async function importOne(file: File | string): Promise<Import> {
  if (typeof file === 'string') return invoke<Import>('import_pdf', { path: file })
  if (file.size > 128 * 1024 * 1024) throw new Error('单份 PDF 不能超过 128 MiB')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const head = new TextDecoder().decode(bytes.subarray(0, 10))
  const tail = new TextDecoder().decode(bytes.slice(-4096))
  if (!/^%PDF-[12]\.\d/.test(head) || !tail.includes('startxref') || !tail.includes('%%EOF'))
    throw new Error('文件不是有效的 PDF')
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const id = Array.from(hash, (v) => v.toString(16).padStart(2, '0')).join('')
  await database.storePdf(id, bytes)
  return { id, name: file.name, size: bytes.length }
}

export function usePapers(
  project: Project,
  edit: EditProject,
  go: Go,
  notify: (text: string) => void,
  preview?: (file: File | string) => void,
) {
  const [dropping, setDropping] = useState(false)
  const [busy, setBusy] = useState(false)
  const loading = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)
  const importFiles = async (files: (File | string)[], position?: { page: number; zoom: number }) => {
    if (loading.current || !files.length) return
    loading.current = true
    setBusy(true)
    let first = '',
      added = 0,
      restored = 0,
      duplicates = 0
    const errors: string[] = []
    const seen = new Set(project.papers.map((p) => p.id))
    for (const file of files) {
      if (!mounted.current) break
      try {
        const { id, name, size } = await importOne(file)
        first ||= id
        if (seen.has(id)) {
          duplicates++
          continue
        }
        seen.add(id)
        edit((p) => {
          if (restorePaper(p, id)) {
            restored++
            return
          }
          const paper = createPaper(id, name, size)
          if (files.length === 1 && position) {
            paper.page = position.page
            paper.zoom = position.zoom
          }
          p.papers.unshift(paper)
          added++
          p.filter = ''
          delete p.libraryTopic
          p.libraryFilter = 'all'
        })
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e))
      }
    }
    setBusy(false)
    loading.current = false
    if (!mounted.current) return
    if (first) go(files.length === 1 ? paperTab(first) : 'papers')
    const text = [
      added ? '已导入 ' + added + ' 篇文献' : '',
      restored ? '已恢复 ' + restored + ' 篇文献' : '',
      duplicates ? duplicates + ' 篇已在项目中' : '',
      errors.length ? errors[0] : '',
    ].filter(Boolean)
    notify(text.join(' · '))
  }
  const importRef = useRef(importFiles)
  useEffect(() => {
    importRef.current = async (files) => {
      if (preview && files.length === 1) return preview(files[0])
      await importFiles(files)
    }
  })
  useEffect(() => {
    mounted.current = true
    const subscription = isTauri()
      ? getCurrentWebview().onDragDropEvent((event) => {
          if (!mounted.current || document.querySelector('dialog[open]')) return
          const e = event.payload
          setDropping(e.type === 'enter' || e.type === 'over')
          if (e.type === 'drop') void importRef.current(e.paths)
        })
      : undefined
    const drag = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      if (isTauri() || document.querySelector('dialog[open]')) return
      setDropping(event.type === 'dragover')
      if (event.type === 'drop') void importRef.current(Array.from(event.dataTransfer.files))
    }
    for (const type of ['dragover', 'dragleave', 'drop'] as const) window.addEventListener(type, drag)
    return () => {
      mounted.current = false
      void subscription?.then((remove) => remove())
      for (const type of ['dragover', 'dragleave', 'drop'] as const) window.removeEventListener(type, drag)
    }
  }, [])
  const choose = async () => {
    if (!isTauri()) {
      input.current?.click()
      return
    }
    try {
      const paths = await open({ multiple: true, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
      if (paths) await importFiles(paths)
    } catch {
      notify('未能打开文件选择器，请拖入 PDF')
    }
  }
  return { busy, dropping, choose, input, importFiles }
}

export function usePaperBytes(id: string | undefined) {
  const [loaded, setLoaded] = useState<{ id: string; bytes?: Uint8Array; error?: string }>()
  useEffect(() => {
    if (!id) return
    let active = true
    database
      .readPdf(id)
      .then((bytes) => {
        if (active) setLoaded({ id, bytes })
      })
      .catch(() => {
        if (active) setLoaded({ id, error: '文献暂时无法读取，请重新导入原件' })
      })
    return () => {
      active = false
    }
  }, [id])
  return loaded?.id === id ? loaded : undefined
}
