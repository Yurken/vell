import type { Draft, Project } from '../../shared/model'
import { validBibKey } from '../library/keys'
import { paperReference } from './paperCitation'
import { snapshot } from './shared'
import { editSource } from './sourceDocument'
import { mainFile, readTexFile, updateTexFile } from './texFiles'
import { referenceIndexForTex, texCommands, type TexReference } from './texReferences'
import { sourceView } from './texWriter'

export type CitationTarget = {
  fileName: string
  citationKey?: string
  paperId?: string
  bibFile?: string
} & ({ afterText: string } | { position: number; expected: string; entry?: TexReference })

export function canCite(entry: TexReference) {
  return !entry.missing && !entry.duplicate && !entry.generated && !!validBibKey(entry.key)
}

function position(text: string, target: CitationTarget) {
  if ('afterText' in target) {
    const anchor = target.afterText
    const at = text.indexOf(anchor)
    if (!anchor.trim() || at < 0 || text.lastIndexOf(anchor) !== at)
      throw Error('请重新读取目标文件，提供只出现一次的原文片段。')
    return at + anchor.length
  }
  if (
    text !== target.expected ||
    !Number.isSafeInteger(target.position) ||
    target.position < 0 ||
    target.position > text.length
  )
    throw Error('插入位置已变化，请重新选择。')
  return target.position
}

function cite(text: string, at: number, key: string) {
  const commands = texCommands(text)
  const start = commands.find((c) => c.name === 'begin' && c.value === 'document')
  const end = commands.find((c) => c.name === 'end' && c.value === 'document')
  if (
    (start && at < start.end) ||
    (end && at > end.start) ||
    (/[\uD800-\uDBFF]/.test(text.charAt(at - 1)) && /[\uDC00-\uDFFF]/.test(text.charAt(at)))
  )
    throw Error('请将光标放在正文中。')
  let inList = false
  for (const cmd of commands) {
    if (cmd.start > at) break
    const citation = cmd.name.includes('cite') && cmd.name !== 'nocite'
    if (cmd.start === at && !citation) break
    if (cmd.value === 'thebibliography') {
      if (cmd.name === 'begin') inList = true
      if (cmd.name === 'end') inList = false
    }
    if (at > cmd.end) continue
    if (citation && !inList) {
      if (cmd.value.split(',').some((v) => v.trim() === key)) throw Error('此处已引用 ' + key)
      const extra = (cmd.value && !cmd.value.endsWith(',') ? ',' : '') + key
      const close = cmd.end - 1
      return {
        text: text.slice(0, close) + extra + text.slice(close),
        start: cmd.start,
        cursor: cmd.end + extra.length,
        merged: true,
      }
    }
    if (at < cmd.end) throw Error('请将光标移到命令之外。')
  }
  if (inList) throw Error('请将光标移到参考文献列表之外。')
  const command = '\\cite{' + key + '}'
  const next = text.slice(0, at) + command + text.slice(at)
  // Reuse the same literal parser as the index and preview. A commented,
  // escaped or verbatim command would not produce a reference.
  if (!texCommands(next).some((c) => c.start === at && c.name === 'cite' && c.value === key))
    throw Error('请将光标移出注释或代码示例。')
  return { text: next, start: at, cursor: at + command.length, merged: false }
}

export function prepareTexCitation(p: Project, d: Draft, target: CitationTarget) {
  const { fileName, paperId } = target
  if (!/\.tex$/i.test(fileName)) throw Error('请选择 .tex 源文件插入引用。')
  const remote = 'afterText' in target
  if (target.bibFile && !paperId) throw Error('追加书目需要指定文献库中的 paperId。')
  const index = referenceIndexForTex(p, d, remote)
  const plan = paperId ? paperReference(p, d, { ...target, paperId }, index, remote) : undefined
  const entry = plan?.entry ?? index.entries.find((r) => r.key === target.citationKey)
  if (!entry || !canCite(entry)) throw Error('请使用文稿内已定义且唯一的有效书目键。')
  if (!remote && !paperId) {
    const prior = target.entry
    if (
      !prior ||
      entry.file !== prior.file ||
      entry.offset !== prior.offset ||
      entry.title !== prior.title ||
      entry.authors !== prior.authors ||
      entry.year !== prior.year ||
      entry.doi !== prior.doi ||
      entry.paperId !== prior.paperId
    )
      throw Error('书目已变化，请重新选择。')
  }
  const key = entry.key
  const view = fileName === mainFile(d) ? sourceView(p, d, undefined, remote) : undefined
  const text = view?.text ?? readTexFile(d, fileName)
  const at = position(text, target)
  const change = cite(text, at, key)
  // Build both edits on a copy. Validate the combined size and the exact
  // round trip before creating a version or touching the live manuscript.
  const updated = { ...d }
  if (plan?.record) {
    const old = readTexFile(d, entry.file)
    const gap = !old ? '' : old.endsWith('\n\n') ? '' : old.endsWith('\n') ? '\n' : '\n\n'
    updateTexFile(updated, entry.file, old + gap + plan.record + '\n', old)
  }
  if (view) {
    if (
      !editSource(updated, view, change.text) ||
      sourceView(p, updated, undefined, remote).text !== change.text
    )
      throw Error('请保留已有图片和自动生成的引用。')
    if (updated.blocks.length > 3000) throw Error('段落超过 3000 个，请拆分后再插入。')
  } else updateTexFile(updated, fileName, change.text, text)
  const result = {
    draftId: d.id,
    fileName,
    citationKey: key,
    cursor: change.cursor,
    merged: change.merged,
    ...(plan && { paperId, bibFile: entry.file, added: !!plan.record }),
  }
  return {
    result,
    updated,
    plan,
    before: change.text
      .slice(Math.max(0, change.start - 64), change.start)
      .split('\n')
      .at(-1)!,
    command: change.text.slice(change.start, change.cursor),
    after: change.text.slice(change.cursor, change.cursor + 64).split('\n')[0],
  }
}

export function insertTexCitation(
  p: Project,
  d: Draft,
  target: CitationTarget,
  reviewed?: Pick<ReturnType<typeof prepareTexCitation>, 'result' | 'plan'>,
) {
  const { updated, result, plan } = prepareTexCitation(p, d, target)
  if (
    reviewed &&
    (JSON.stringify(reviewed.result) !== JSON.stringify(result) || reviewed.plan?.record !== plan?.record)
  )
    throw Error('书目已变化，请重新选择。')
  if (plan?.record && !target.bibFile) throw Error('请选择新增书目所在的 .bib 文件。')
  if ('afterText' in target || target.paperId) {
    snapshot(d, p)
    d.versions[0].label = '插入 LaTeX 引用前'
  }
  d.texProject = updated.texProject
  if (target.fileName === mainFile(d)) {
    d.blocks = updated.blocks
    d.tex = updated.tex
    d.cursor = updated.cursor
    delete d.lastInsert
    delete d.lastRewrite
  }
  return result
}
