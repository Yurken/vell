import { invoke } from '@tauri-apps/api/core'

type Target = 'draft' | 'experiment' | 'text' | 'image' | 'web' | 'references'
export type Drop = { target: Target; file: File }
export type Input = File | string
export function nameOf(file: Input) {
  return typeof file === 'string' ? file.split(/[\\/]/).at(-1)! : file.name
}

export function route(files: Input[]) {
  const names = files.map(nameOf)
  if (!names.length) throw Error('未找到可读取的文件。')
  if (names.every((name) => /\.pdf$/i.test(name))) return 'pdf' as const
  if (names.length !== 1) throw Error('一次可拖入多份 PDF，其他文件请逐个拖入。')
  const name = names[0]
  // A backup is streamed by its own reader, never through read_drop_file.
  if (/\.vell$/i.test(name)) return 'backup' as const
  if (/\.(bib|bibtex|ris|json)$/i.test(name)) return 'references' as const
  if (/\.(docx|tex)$/i.test(name)) return 'draft' as const
  if (/\.(txt|md|markdown|mdown)$/i.test(name)) return 'text' as const
  if (/\.(csv|tsv|log)$/i.test(name)) return 'experiment' as const
  if (/\.html?$/i.test(name)) return 'web' as const
  if (/\.(png|jpe?g|webp)$/i.test(name)) return 'image' as const
  throw Error('暂不支持该格式。可拖入 Vell 备份、PDF、书目、文稿、笔记、网页、图片或实验数据。')
}

const limits: Record<Target, number> = { draft: 32, experiment: 2, text: 2, web: 2, references: 8, image: 16 }
export async function readDrop(input: Input, target: Target, batch?: string[]): Promise<Drop> {
  const name = nameOf(input)
  const file =
    typeof input === 'string'
      ? new File(
          [await invoke<ArrayBuffer>('read_drop_file', { path: input, ...(batch && { batch }) })],
          name,
        )
      : input
  const limit = /\.tex$/i.test(file.name) ? 2 : limits[target]
  if (file.size > limit * 1024 ** 2) throw Error('文件超过 ' + limit + ' MiB，请拆分后导入。')
  if (!file.size) throw Error('文件为空。')
  if (target === 'image') {
    const type = /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg'
    const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
    const image =
      type === 'image/png'
        ? [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n)
        : type === 'image/jpeg'
          ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
          : /^RIFF[\s\S]{4}WEBP/.test(String.fromCharCode(...bytes))
    if (!image) throw Error('图片格式和扩展名不符。')
    return { target, file: new File([file], name, { type }) }
  }
  return { target, file }
}
