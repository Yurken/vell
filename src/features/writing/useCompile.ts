import { useEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import type { Project, Draft } from '../../shared/model'
import { download } from '../../shared/files'
import { draftFigures } from './figures'
import { referenceText } from '../web/address'
import { asTex, references } from './shared'

type Proof = { token: string; warnings: string[]; bytes: Uint8Array }

async function manuscript(project: Project, draft: Draft) {
  const images = await draftFigures(draft)
  const papers = references(project, draft)
  const numbers = new Map(papers.map((paper, i) => [paper.id, i + 1]))
  return {
    title: draft.title,
    blocks: draft.blocks.map(({ text, section, source, web }, i) => ({
      figure: images.get(i)?.data.split(',')[1],
      text,
      section: !!section,
      cite: source
        ? { number: numbers.get(source.paperId) ?? 0, page: source.page }
        : web
          ? { number: numbers.get(web.id) ?? 0, page: 0, web: true }
          : undefined,
    })),
    references: papers.map(referenceText),
  }
}

export function useCompile(project: Project, draft: Draft) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [proof, setProof] = useState<Proof>()
  const [saved, setSaved] = useState(false)
  const desktop = isTauri()

  async function perform(message: string, task: () => Promise<void>) {
    if (busy) return
    setBusy(message)
    setError('')
    setSaved(false)
    try {
      await task()
    } catch (e) {
      setError(
        e instanceof Error && /插图/.test(e.message)
          ? e.message
          : typeof e === 'string' && /[\u4e00-\u9fff]/.test(e)
            ? e
            : '排版未完成，请检查本机环境。',
      )
    } finally {
      setBusy('')
    }
  }

  const compile = () =>
    perform('正在本机排版…', async () => {
      setProof(undefined)
      const result = await invoke<Omit<Proof, 'bytes'>>('compile_draft', {
        draft: await manuscript(project, draft),
      })
      const buffer = await invoke<ArrayBuffer>('read_compiled_pdf', { token: result.token })
      setProof({ ...result, bytes: new Uint8Array(buffer) })
    })
  const save = () =>
    perform('正在保存 PDF…', async () => {
      if (proof) setSaved(await invoke<boolean>('save_compiled_pdf', { token: proof.token }))
    })
  const exportTex = () => download(draft.title + '.tex', asTex(project, draft), 'application/x-tex')
  return { proof, busy, error, saved, desktop, compile, save, exportTex }
}

export function useProofCanvas(pdf: PDFDocumentProxy | undefined, page: number) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!pdf) return
    let active = true
    let task: RenderTask | undefined
    setFailed(false)
    const canvas = ref.current
    if (canvas) canvas.width = 0
    void pdf
      .getPage(page)
      .then(async (item) => {
        if (!active || !canvas) return
        const viewport = item.getViewport({ scale: 2 })
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        task = item.render({ canvas, viewport, background: '#fff' })
        await task.promise
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      task?.cancel()
    }
  }, [pdf, page])
  return { ref, failed }
}
