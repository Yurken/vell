import { invoke, isTauri } from '@tauri-apps/api/core'
import { uid } from '../../shared/model'
import { nameOf, readDrop, route, type Input } from '../imports/files'
import type { Material } from './materialScope'

export type LocalFile = { input: Input; id: string }
export type ChatFiles = { pdfs: LocalFile[]; items: Material[] }

export const acceptFiles =
  '.pdf,.txt,.md,.markdown,.mdown,.csv,.tsv,.log,.docx,.tex,.html,.htm,.bib,.bibtex,.ris,.json,.png,.jpg,.jpeg,.webp'

function fileType(input: Input) {
  const name = nameOf(input)
  if (
    !name ||
    /\p{Cc}/u.test(name) ||
    !acceptFiles.split(',').some((ext) => name.toLowerCase().endsWith(ext))
  )
    throw Error('此文件无法附加到对话，请选择 PDF、文稿、文本、表格、书目或图片。')
  return route([input])
}

export async function readPdf(input: Input) {
  if (typeof input === 'string')
    return new Uint8Array(await invoke<ArrayBuffer>('preview_pdf', { path: input }))
  if (input.size > 128 * 1024 ** 2) throw Error('文件大小超过 128 MiB。')
  return new Uint8Array(await input.arrayBuffer())
}

function decode(bytes: ArrayBuffer) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (!text.includes('\0')) return text
  } catch {
    /* Invalid UTF-8. */
  }
  throw Error('文件无法读取，请选择 UTF-8 文本。')
}

export async function readAttachment(input: Input, signal: AbortSignal, batch?: string[]): Promise<Material> {
  const type = fileType(input)
  if (type === 'backup' || type === 'pdf') throw Error('请选择可读取的文本。')
  const { file } = await readDrop(input, type, batch)
  signal.throwIfAborted()
  let text: string
  let label = file.name
  if (type === 'image') {
    if (!isTauri()) throw Error('请在桌面版识别图片文字。')
    const { recognize } = await import('../reader/ocr')
    text = await recognize(file, 'auto', signal)
    label += ' · 识别文字'
  } else if (type === 'draft' && /\.docx$/i.test(file.name)) {
    const { readWord } = await import('../word/read')
    const { title, blocks } = readWord(new Uint8Array(await file.arrayBuffer()))
    text = [title, ...blocks.map((block) => block.text)].filter(Boolean).join('\n\n')
  } else {
    text = decode(await file.arrayBuffer())
    if (type === 'web') text = (await import('../web/extractPage')).extractPage(text).text
  }
  signal.throwIfAborted()
  if (!text.trim()) throw Error('没有可提取的文字。')
  if (text.length > 64000) throw Error('文字超过 64,000 字符，请分段后再添加。')
  return {
    id: uid(),
    label,
    text,
    external: true,
    ...(type === 'image' ? { captureOrigin: 'ocr' as const } : {}),
  }
}

// Only the selected PDF is opened, and only selected page text enters a request.
export async function readChatFiles(files: Input[], signal: AbortSignal): Promise<ChatFiles> {
  if (!files.length) throw Error('未找到可读取的文件。')
  if (files.length > 12) throw Error('一次最多附加 12 个文件。')
  const types = files.map(fileType)
  const batch = files.length > 1 && files.every((f): f is string => typeof f === 'string') ? files : undefined
  const pdfs: LocalFile[] = []
  const items: Material[] = []
  for (const [i, input] of files.entries()) {
    signal.throwIfAborted()
    if (types[i] === 'pdf') {
      pdfs.push({ input, id: uid() })
      continue
    }
    try {
      const item = await readAttachment(input, signal, batch)
      items.push(item)
    } catch (err) {
      const reason =
        err instanceof Error && !(err instanceof DOMException)
          ? err.message
          : typeof err === 'string' && /^[\u4e00-\u9fff][^\r\n]{0,120}$/u.test(err)
            ? err
            : '文件读取失败，请重试。'
      throw Error(nameOf(input) + ' · ' + reason)
    }
  }
  return { pdfs, items }
}

export function appendAttachments(current: Material[], incoming: Material[]) {
  const result = [...current]
  for (const next of incoming) {
    if (!result.some((m) => m.external && !m.source && m.label === next.label && m.text === next.text))
      result.push(next)
  }
  return result
}
