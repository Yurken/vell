import { useCallback, useLayoutEffect, useRef, useState, type ClipboardEvent } from 'react'
import { uid } from '../../shared/model'
import { useLatest } from '../../shared/useLatest'
import { MAX_IMAGE } from '../attachments/images'
import { renderRaster } from '../attachments/renderRaster'
import { registerImageTarget, type Mode } from '../codex/session'

export type ChatImage = { id: string; label: string; image: string; imageTokens: number }
export type ReservedImage = { label: string; bytes: number }
export const maxChatBytes = 16 * 1024 ** 2
export const imagesTooLarge = '本条消息的图片处理后合计超过 16 MiB，请移除部分图片或分次发送。'
export const imagePrompt = '请解读图片。'
const invalid = '请粘贴有效的 PNG、JPEG 或 WebP 图片。'

// The canvas emits PNG data URLs. Count the actual bytes, excluding the
// transport prefix, Base64 expansion and trailing padding.
export function imageBytes(uri: string) {
  const length = uri.length - 'data:image/png;base64,'.length
  return (length / 4) * 3 - (uri.endsWith('==') ? 2 : uri.endsWith('=') ? 1 : 0)
}

export function totalImageBytes(images: (ChatImage | ReservedImage)[]) {
  return images.reduce((sum, item) => sum + ('image' in item ? imageBytes(item.image) : item.bytes), 0)
}

export function chatPrompt(prompt: string, images: ChatImage[]) {
  return prompt.trim() || (images.length ? imagePrompt : '')
}

// Some WebViews expose files only on items. Read synchronously during paste,
// using just one representation, and leave ordinary text paste to the editor.
export function clipboardImages(data: DataTransfer): File[] {
  const image = (file: File) =>
    file.type.startsWith('image/') || (!file.type && /\.(png|jpe?g|webp)$/i.test(file.name))
  const files = Array.from(data.files ?? []).filter(image)
  if (files.length) return files
  return Array.from(data.items ?? []).flatMap((item) => {
    const file = item.kind === 'file' && item.getAsFile()
    return file && (image(file) || item.type.startsWith('image/')) ? [file] : []
  })
}

const limits = { edgeLimit: 2048, byteLimit: MAX_IMAGE, allowWebp: true }

export function useImagePaste(
  images: (ChatImage | ReservedImage)[],
  append: (items: ChatImage[]) => void,
  report: (message: string) => void,
  blocked = false,
  target?: { project: string; mode: Mode; scope?: string },
) {
  const bytes = totalImageBytes(images)
  const latest = useLatest({ images, bytes, append, report, blocked })
  const pending = useRef<File[]>([])
  const [reading, setReading] = useState(false)
  const { project, mode, scope } = target ?? {}
  useLayoutEffect(() => {
    if (!project || !mode || blocked || reading) return
    return registerImageTarget({
      project,
      mode,
      reserved: latest.current.images.map((item) => ({
        label: item.label,
        bytes: 'image' in item ? imageBytes(item.image) : item.bytes,
      })),
      append: (items) => latest.current.append(items),
    })
  }, [project, mode, scope, images.length, bytes, blocked, reading, latest])
  const cancel = useCallback(() => {
    pending.current = []
    setReading(false)
  }, [])
  useLayoutEffect(() => {
    window.addEventListener('vell-cover', cancel)
    return () => {
      window.removeEventListener('vell-cover', cancel)
      pending.current = []
    }
  }, [cancel])

  async function read(queue: File[]) {
    setReading(true)
    try {
      const incoming: ChatImage[] = []
      const labels = new Set(images.map((item) => item.label))
      let added = 0
      let i = 1
      // Consecutive paste events can enqueue more files while decoding.
      for (const file of queue) {
        const { src: image, w, h } = await renderRaster(file, limits)
        if (pending.current !== queue || document.documentElement.dataset.vellLocked) return
        added += imageBytes(image)
        if (latest.current.bytes + added > maxChatBytes) throw Error(imagesTooLarge)
        while (labels.has('粘贴图片 ' + i)) i++
        const label = '粘贴图片 ' + i++
        // Estimate the visual context separately from the transfer size.
        const imageTokens = Math.min(1024, Math.max(64, Math.ceil(w / 32) * Math.ceil(h / 32)))
        incoming.push({ id: uid(), label, image, imageTokens })
      }
      if (!latest.current.blocked) latest.current.append(incoming)
    } catch (err) {
      if (pending.current === queue)
        latest.current.report(err instanceof Error && !(err instanceof DOMException) ? err.message : invalid)
    } finally {
      if (pending.current === queue) cancel()
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = clipboardImages(e.clipboardData)
    if (!files.length) return
    e.preventDefault()
    addImages(files)
  }
  function addImages(files: File[]) {
    if (!files.length || blocked || document.documentElement.dataset.vellLocked) return
    const queue = pending.current
    if (bytes >= maxChatBytes) return report(imagesTooLarge)
    const start = !queue.length
    queue.push(...files)
    if (start) void read(queue)
  }
  return { onPaste, addImages, reading, cancel, isPending: () => pending.current.length > 0 }
}
