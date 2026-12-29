import type { Project } from '../../shared/model'
import { dimensions, pngSize } from '../attachments/images'
import { dateValue, venueAddress } from '../venues/shared'

export const stickers = {
  idea: [
    '想法',
    '#b46d17',
    'M9 18h6M10 21h4M9 15c0-3-4-3-4-8a7 7 0 0 1 14 0c0 5-4 5-4 8zM12 15v-5l2-2M12 10l-2-2',
  ],
  star: ['重点', '#b44e46', 'M12 2l3 6.4 7 1-5 5 1.2 7-6.2-3.5-6.2 3.5 1.2-7-5-5 7-1z'],
  question: ['疑问', '#7555b4', 'M5 16L3 21l6-2a9 8 0 1 0-4-3M9 8a3 2.5 0 1 1 4 2.5q-1 .5-1 2M12 15v.2'],
  test: ['实验', '#108570', 'M8 3h8M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8M10 17h.2M14 18h.2'],
  book: ['文献', '#346da9', 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14M5 9h3m-3 4h3m8-4h3m-3 4h3'],
  flag: ['目标', '#b14876', 'M5 22V3q4-2 8 0t7 0v10q-3 2-7 0t-8 0'],
} as const

export type NodeContentData = {
  note?: string
  tags?: string[]
  task?: { done: boolean; date?: string }
  url?: string
  targetId?: string
  equation?: string
  sticker?: keyof typeof stickers
  picture?: string
  attachment?: { name: string; text: string }
  // Base64 mono PCM only. Restored projects never supply an audio URL or a codec.
  audio?: string
}

export const maxNote = 4000
export const maxEquation = 1024
export const maxTags = 12
export const maxTag = 32
export const maxSeconds = 30
const rate = 16000
const png = 'data:image/png;base64,'
const maxImage = 256 * 1024
const maxAttachment = 128 * 1024

function decode(data: string, limit: number) {
  if (!data || data.length > Math.ceil(limit / 3) * 4 || data.length % 4) throw Error()
  const raw = atob(data)
  if (raw.length > limit || btoa(raw) !== data) throw Error()
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export function validPicture(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith(png)) return false
  try {
    const { width, height } = pngSize(decode(value.slice(png.length), maxImage))
    return Math.max(width, height) <= 480
  } catch {
    return false
  }
}

function attachmentName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length <= 160 &&
    !/[\\/:*?"<>|\p{Cc}\p{Cf}]/u.test(name) &&
    /^.+\.(txt|md|bib|json)$/i.test(name)
  )
}

function validText(value: unknown) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxAttachment &&
    !value.includes('\0') &&
    new TextEncoder().encode(value).length <= maxAttachment
  )
}

function only(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.includes(key))
  )
}

const fields = [
  'note',
  'tags',
  'task',
  'url',
  'targetId',
  'equation',
  'sticker',
  'picture',
  'attachment',
  'audio',
]
export function validContent(v: unknown): v is NodeContentData {
  if (!only(v, fields)) return false
  const { note, tags, task, url, targetId, equation, sticker, picture, attachment, audio } = v
  if ('note' in v && (typeof note !== 'string' || note.length > maxNote)) return false
  if (
    'tags' in v &&
    (!Array.isArray(tags) ||
      tags.length > maxTags ||
      new Set(tags).size !== tags.length ||
      !tags.every((t) => typeof t === 'string' && t.trim() && t.length <= maxTag && !/\p{Cc}/u.test(t)))
  )
    return false
  if (
    'task' in v &&
    (!only(task, ['done', 'date']) ||
      typeof task.done !== 'boolean' ||
      ('date' in task && (typeof task.date !== 'string' || !dateValue(task.date))))
  )
    return false
  if ('url' in v && (typeof url !== 'string' || !url || venueAddress(url) !== url)) return false
  if ('targetId' in v && (typeof targetId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(targetId))) return false
  if ('equation' in v && (typeof equation !== 'string' || equation.length > maxEquation)) return false
  if ('sticker' in v && (typeof sticker !== 'string' || !Object.hasOwn(stickers, sticker))) return false
  if ('picture' in v && !validPicture(picture)) return false
  if (
    'attachment' in v &&
    (!only(attachment, ['name', 'text']) || !attachmentName(attachment.name) || !validText(attachment.text))
  )
    return false
  if ('audio' in v) {
    try {
      if (typeof audio !== 'string' || decode(audio, maxSeconds * rate * 2).length % 2) return false
    } catch {
      return false
    }
  }
  return true
}

// Keep embedded media well within Vell's 64 MiB archive manifest, including base64 overhead.
export function allowsMedia(project: Project, old: NodeContentData, next: NodeContentData) {
  const size = (c?: NodeContentData) =>
    (c?.picture?.length ?? 0) +
    (c?.audio?.length ?? 0) +
    (c?.attachment ? new TextEncoder().encode(JSON.stringify(c.attachment)).length : 0)
  let total = size(next) - size(old)
  if (total <= 0) return true
  for (const map of project.mindMaps ?? []) for (const node of map.nodes) total += size(node.content)
  return total <= 12 * 1024 ** 2
}

export async function localPicture(file: File) {
  if (!file.size || file.size > 16 * 1024 ** 2) throw Error('请选择不超过 16 MiB 的 PNG 或 JPEG 图片。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { format } = dimensions(bytes)
  if (format === 'png') pngSize(bytes)
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/' + format }))
  try {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('无法处理图片。')
    for (const edge of [480, 320, 224]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/png')
      if (validPicture(data)) return data
    }
    throw Error('图片过大，请先裁剪。')
  } finally {
    bitmap.close()
  }
}

export async function localAttachment(file: File) {
  if (!attachmentName(file.name)) throw Error('请选择 TXT、Markdown、BibTeX 或 JSON 文件。')
  if (!file.size || file.size > maxAttachment) throw Error('附件为空或超过 128 KiB。')
  const fail = Error('请选择 UTF-8 文本文件。')
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer())
  } catch {
    throw fail
  }
  if (!validText(text)) throw fail
  return { name: file.name, text }
}

export async function localAudio(file: Blob) {
  if (!file.size || file.size > 6 * 1024 ** 2) throw Error('音频为空或超过 6 MiB。')
  const ctx = new OfflineAudioContext(1, 1, rate)
  const data = await ctx.decodeAudioData(await file.arrayBuffer()).catch(() => {
    throw Error('无法解码，请换用 WAV 或 MP3 文件。')
  })
  if (!data.length || data.duration > maxSeconds) throw Error('请选择 30 秒以内的语音。')
  const samples = data.getChannelData(0)
  const bytes = new DataView(new ArrayBuffer(samples.length * 2))
  for (let i = 0; i < samples.length; i++)
    bytes.setInt16(i * 2, Math.min(1, Math.max(-1, samples[i])) * 32767, true)
  const pcm = new Uint8Array(bytes.buffer)
  let raw = ''
  for (let i = 0; i < pcm.length; i += 8192) raw += String.fromCharCode(...pcm.subarray(i, i + 8192))
  return btoa(raw)
}

export function voiceDuration(data: string) {
  return Math.ceil(
    ((data.length * 3) / 4 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)) / 2 / rate,
  )
}

export function playVoice(context: AudioContext, encoded: string, ended: () => void) {
  const pcm = new DataView(decode(encoded, maxSeconds * rate * 2).buffer)
  const source = context.createBufferSource()
  source.buffer = context.createBuffer(1, pcm.byteLength / 2, rate)
  const samples = source.buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.getInt16(i * 2, true) / 32768
  source.connect(context.destination)
  source.onended = ended
  source.start()
}

export function contentMarkdown(data: NodeContentData): string[] {
  const { sticker, task, tags, url, targetId, equation, note, picture, attachment, audio } = data
  const lines: string[] = []
  if (sticker) lines.push('贴纸 · ' + stickers[sticker][0])
  if (task) lines.push([task.done ? '已完成' : '待办', task.date].filter(Boolean).join(' · '))
  if (tags?.length) lines.push('标签 · ' + tags.join('、'))
  if (equation) lines.push(...('公式 · ' + equation).split(/\r\n?|\n/))
  if (note) lines.push(...('备注 · ' + note).split(/\r\n?|\n/))
  if (url) lines.push(url)
  if (targetId) lines.push('节点链接')
  if (picture) lines.push('图片')
  if (attachment) lines.push('附件 · ' + attachment.name)
  if (audio) lines.push('语音 · ' + voiceDuration(audio) + ' 秒')
  return lines
}
