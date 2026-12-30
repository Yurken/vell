import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { citedPages, type Project, type Draft } from '../../shared/model'
import { draftFigures } from './figures'
import { texBase64Limit, texPixels } from '../tools/scaleFigure'
import { publicAddress, referenceText } from '../web/address'
import { texInput } from './texInput'
import { customTex, sourceView } from './texWriter'
import { previewSource } from './texPreview'
import { references } from './shared'

export type Proof = { token: string; warnings: string[]; bytes: Uint8Array; modified?: number }

export async function compileManuscript(
  project: Project,
  draft: Draft,
  resized?: (count: number) => void,
  notice?: (text: string) => void,
) {
  const source = customTex(draft) ? previewSource(draft, sourceView(project, draft).text) : undefined
  if (source?.notice) notice?.(source.notice)
  const images = await draftFigures(draft, 'tex')
  resized?.(Array.from(images.values()).filter((image) => image.resized).length)
  const papers = references(project, draft)
  const numbers = new Map(papers.map((paper, i) => [paper.id, i + 1]))
  return {
    title: draft.title,
    ...(source && { latex: source.text }),
    blocks: draft.blocks.map((block, i) => {
      const image = images.get(i)
      if ((block.figure || block.image) && !image)
        throw Error('第 ' + (i + 1) + ' 段插图未能生成，请检查原件。')
      const figure = image?.data.split(',')[1]
      if (
        image &&
        (!figure ||
          figure.length > (block.image ? texBase64Limit : Math.ceil((8 * 1024 * 1024) / 3) * 4) ||
          image.width * image.height > texPixels)
      )
        throw Error('第 ' + (i + 1) + ' 段插图超过排版上限，请缩小至 8 MiB、800 万像素以内。')
      const anchors = citedPages(block)
      const pages: { number: number; page: number; unpaged?: boolean }[] = anchors.map(
        ({ paperId, page }) => ({
          number: numbers.get(paperId) ?? 0,
          page,
        }),
      )
      for (const id of new Set(block.referenceIds))
        if (!anchors.some((s) => s.paperId === id))
          pages.push({ number: numbers.get(id) ?? 0, page: 0, unpaged: true })
      // Keep the original single-citation payload for manuscripts without extra pages.
      const cite = block.web ? { number: numbers.get(block.web.id) ?? 0, page: 0, web: true } : pages.shift()
      return {
        figure,
        text: block.section ? block.text : texInput(block.text),
        section: !!block.section,
        cite,
        ...(pages.length ? { extraCites: pages } : {}),
      }
    }),
    references: papers.map((ref) => referenceText(ref.url ? { ...ref, url: publicAddress(ref.url) } : ref)),
  }
}

export async function compileProof(project: Project, draft: Draft, guard?: () => void): Promise<Proof> {
  if (!isTauri()) throw Error('本地编译需要桌面版 Vell 和 TeX Live。')
  let scaled = 0
  const notes: string[] = []
  const manuscript = await compileManuscript(
    project,
    draft,
    (count) => {
      scaled = count
    },
    (s) => notes.push(s),
  )
  guard?.()
  const result = await invoke<Pick<Proof, 'token' | 'warnings'>>('compile_draft', { draft: manuscript })
  guard?.()
  const buffer = await invoke<ArrayBuffer>('read_compiled_pdf', { token: result.token })
  guard?.()
  const warnings = scaled ? [...result.warnings, scaled + ' 张插图已按比例缩小，原图保留。'] : result.warnings
  return {
    ...result,
    warnings: [...notes, ...warnings],
    bytes: new Uint8Array(buffer),
    modified: draft.modified,
  }
}

type CompileState = {
  draftId: string
  proof?: Proof
  busy?: string
  error?: string
  saved?: boolean
}

export function useCompile(project: Project, draft: Draft) {
  const [state, setState] = useState<CompileState>()
  const generation = useRef(0)
  const proof = state?.proof
  const desktop = isTauri()

  // Closing the pane or receiving an approved proof supersedes any pending local job.
  const close = useCallback(() => {
    generation.current++
    setState(undefined)
  }, [])
  const show = useCallback((draftId: string, result?: Proof) => {
    generation.current++
    setState({ draftId, proof: result })
  }, [])
  useEffect(
    () => () => {
      generation.current++
    },
    [],
  )

  async function perform(
    busy: string,
    task: (guard: () => void) => Promise<Pick<CompileState, 'proof' | 'saved'>>,
    keepProof = true,
  ) {
    if (state?.busy) return
    const job = ++generation.current
    const base = { draftId: draft.id, proof: keepProof ? proof : undefined }
    const guard = () => {
      if (job !== generation.current) throw Error('预览已关闭')
    }
    setState({ ...base, busy })
    try {
      const result = await task(guard)
      if (job === generation.current) setState({ ...base, ...result })
    } catch (e) {
      if (job !== generation.current) return
      const error =
        e instanceof Error && /插图|LaTeX/.test(e.message)
          ? e.message
          : typeof e === 'string' && /[\u4e00-\u9fff]/.test(e)
            ? e
            : '排版未完成，请检查本机环境。'
      setState({ ...base, error })
    }
  }

  const compile = (keepProof = false) =>
    perform(
      '正在用 XeLaTeX 编译…',
      async (guard) => ({
        proof: await compileProof(project, draft, guard),
      }),
      keepProof,
    )
  const preview = () => (isTauri() ? compile(true) : show(draft.id))
  const save = () =>
    perform('正在保存 PDF…', async () => ({
      saved: proof && (await invoke<boolean>('save_compiled_pdf', { token: proof.token })),
    }))
  const exportTex = () =>
    perform('正在导出 TeX…', async (guard) => {
      const { exportTexSource } = await import('../tools/exportProject')
      guard()
      await exportTexSource(project, draft)
      return {}
    })
  return { ...state, desktop, compile, preview, show, close, save, exportTex }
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
