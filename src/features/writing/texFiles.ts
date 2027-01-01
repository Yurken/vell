import type { Draft, TexFile, TexProject } from '../../shared/model'
import { checkPaths, pathKey } from '../tools/packageFormat'
import { mainFile } from './texPosition'
import { texManuscript } from './importTex'
import { splitSource } from './sourceDocument'
import type { ImportPreview } from './importText'

export const texExtensions = '.tex,.bib,.sty,.cls,.bst,.bbl'
const supported = /\.(?:tex|bib|sty|cls|bst|bbl)$/i
const maxBytes = 8 * 1024 * 1024
const encoder = new TextEncoder()
export { mainFile, texCursor } from './texPosition'

export function checkTexProject(project: TexProject) {
  if (
    !project ||
    typeof project.main !== 'string' ||
    !/^[^/]+\.tex$/i.test(project.main) ||
    !Array.isArray(project.files)
  )
    throw Error('请选择顶层的 .tex 主文件。')
  if (project.files.length > 255) throw Error('单篇文稿最多包含 256 个源文件。')
  let bytes = 0
  for (const file of project.files) {
    if (
      !file ||
      typeof file.name !== 'string' ||
      !supported.test(file.name) ||
      typeof file.text !== 'string' ||
      file.text.includes('\0')
    )
      throw Error('请选择 UTF-8 编码的 LaTeX 或 BibTeX 文件。')
    bytes += encoder.encode(file.text).length
    if (bytes > maxBytes) throw Error('附属源文件合计不能超过 8 MiB。')
  }
  try {
    checkPaths([project.main, ...project.files.map((file) => file.name)])
  } catch {
    throw Error('文件名冲突或路径无效，请检查名称。已有文件不会被覆盖。')
  }
}
export function validTexProject(value: unknown) {
  try {
    checkTexProject(value as TexProject)
    return true
  } catch {
    return false
  }
}

export function addTexFiles(d: Draft, files: TexFile[]) {
  const project = { main: mainFile(d), files: [...(d.texProject?.files ?? []), ...files] }
  checkTexProject(project)
  d.texProject = project
}

// A name is only a virtual path within this draft. It is never opened on disk.
export function updateTexFile(d: Draft, name: string, text: string | undefined, expected?: string) {
  if (!name || pathKey(name) === pathKey(mainFile(d))) throw Error('请在主文稿中编辑主文件。')
  const files = d.texProject?.files ?? []
  const file = files.find((f) => f.name === name)
  if (expected === undefined && file) throw Error('文件已存在，修改前请读取原文并提供 expectedText。')
  if (expected !== undefined && (!file || file.text !== expected)) throw Error('文件已变化，请重新读取。')
  if (text === undefined && !file) throw Error('文件不存在。')
  const next = {
    main: mainFile(d),
    files: file
      ? text === undefined
        ? files.filter((f) => f !== file)
        : files.map((f) => (f === file ? { name, text } : f))
      : [...files, { name, text: text! }],
  }
  checkTexProject(next)
  d.texProject = next
  if (text === undefined && d.cursor?.tex?.name === name) {
    const { blockId, offset } = d.cursor
    d.cursor = { blockId, offset }
  }
}

export async function readTexFiles(input: File[]) {
  const files = input.filter((file) => !file.webkitRelativePath || supported.test(file.name))
  if (!files.length) throw Error('未找到 LaTeX 或 BibTeX 文件。')
  if (files.length > 256 || files.reduce((n, file) => n + file.size, 0) > maxBytes)
    throw Error('一次最多导入 256 个源文件，合计不超过 8 MiB。')
  const result = await Promise.all(
    files.map(async (file) => {
      const name = file.webkitRelativePath?.split('/').slice(1).join('/') || file.name
      if (!supported.test(name)) throw Error('请选择 .tex、.bib、.sty、.cls、.bst 或 .bbl 文件。')
      try {
        const text = new TextDecoder('utf-8', { fatal: true })
          .decode(await file.arrayBuffer())
          .replace(/\r\n?/g, '\n')
        if (text.includes('\0')) throw Error()
        return { name, text }
      } catch {
        throw Error(name + ' 无法读取，请使用 UTF-8 编码的文本文件。')
      }
    }),
  )
  checkPaths(result.map((f) => f.name))
  return result
}

export function importTexProject(files: TexFile[], chosen?: string): ImportPreview {
  const candidates = files.filter((f) => /^[^/]+\.tex$/i.test(f.name))
  const roots = candidates.filter((f) => /^[ \t]*\\documentclass\b/m.test(f.text))
  const main = chosen
    ? candidates.find((f) => f.name === chosen)
    : (roots.find((f) => /^main\.tex$/i.test(f.name)) ??
      roots[0] ??
      candidates.find((f) => /^main\.tex$/i.test(f.name)) ??
      candidates[0])
  if (!main) throw Error('请选择包含主文件的 LaTeX 文稿。也可在文件栏把 .bib 添加到当前稿件。')
  const texProject = { main: main.name, files: files.filter((f) => f !== main) }
  checkTexProject(texProject)
  const data =
    files.length === 1 || /\\documentclass\b/.test(main.text)
      ? texManuscript(main.text)
      : { ...splitSource(main.text), warnings: ['主文件缺少文档类，已保留完整源码。'] }
  return { ...data, texProject }
}

export function texFileList(d: Draft) {
  return [
    { name: mainFile(d), main: true },
    ...(d.texProject?.files ?? []).map(({ name }) => ({ name, main: false })),
  ]
}

export function readTexFile(d: Draft, name: string) {
  const file = d.texProject?.files.find((f) => f.name === name)
  if (!file) throw Error('文稿中没有这个文件。')
  return file.text
}
