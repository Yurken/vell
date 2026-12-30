import { currentDraft, type Block, type Draft, type Project } from '../../shared/model'
import { snapshot } from './shared'
import { asTex } from './texWriter'
import { equationLabels, texId, texParagraph } from './texSyntax'

const marker = '\n% vell:block='
const outdated = '源稿与当前文稿不一致，请重新导出后修改。'
const protectedPart = '请保留原有段落标记、标题、图片、表格和引用。'

function decodeText(value: string) {
  return value.replace(
    /\$[^$\r\n]+\$|\\(?:textbackslash\{\}|textasciitilde\{\}|textasciicircum\{\}|[%$&#{}_])/g,
    (token) => {
      if (token.startsWith('$')) return token
      if (token === '\\textbackslash{}') return '\\'
      if (token === '\\textasciitilde{}') return '~'
      if (token === '\\textasciicircum{}') return '^'
      return token.slice(1)
    },
  )
}

function decodeDisplay(previous: string, next: string) {
  if (previous.startsWith('\\[') && next.startsWith('\\[') && next.endsWith('\\]'))
    return '$$' + next.slice(2, -2) + '$$'
  const label = /^\\begin\{equation\}\\label\{(eq:[a-zA-Z][a-zA-Z0-9_-]{0,39})\}\n/.exec(previous)
  const end = '\n\\end{equation}'
  if (label && next.startsWith(label[0]) && next.endsWith(end))
    return '$$' + next.slice(label[0].length, -end.length) + '$$ {#' + label[1] + '}'
}

// Treat an external source as proposed text changes, never as a compiler input.
// Anything outside the editable spans must match our own export byte for byte.
export function reviewTex(p: Project, d: Draft, input: string) {
  const source = input.replace(/\r\n/g, '\n').replace(/\n$/, '')
  if (source.length > 4 * 1024 * 1024 || /[\p{Cc}\uFFFD]/u.test(source.replace(/[\n\t]/g, '')))
    throw Error('请选择不超过 4 MiB 的 UTF-8 TeX 源稿。')
  const original = asTex(p, d)
  const before = original.split(marker)
  const after = source.split(marker)
  const ids = [d.id, ...d.blocks.map((block) => block.id)]
  if (before[0] !== after[0] || ids.some((id) => texId(id) !== id)) throw Error(outdated)
  if (after.length !== ids.length || new Set(ids).size !== ids.length) throw Error(protectedPart)
  const changes: { index: number; id: string; prior: string; next: string }[] = []
  const labels = equationLabels(d.blocks)
  for (const [index, block] of d.blocks.entries()) {
    const prev = before[index + 1],
      row = after[index + 1]
    if (prev === row) continue
    const { body, kind } = texParagraph(block, labels)
    const prefix = block.id + '\n'
    const suffix = prev.slice(prefix.length + body.length)
    if (
      kind === 'section' ||
      kind === 'table' ||
      block.image ||
      block.figure ||
      !row.startsWith(prefix) ||
      !row.endsWith(suffix) ||
      row.length < prefix.length + suffix.length
    )
      throw Error(protectedPart)
    const edited = row.slice(prefix.length, -suffix.length)
    let next: string | undefined
    if (kind === 'display') {
      const decoded = decodeDisplay(body, edited)
      if (decoded) next = block.text.trim().startsWith('$$') ? decoded : edited
    } else next = decodeText(edited)
    if (!next?.trim()) throw Error('请保留第 ' + (index + 1) + ' 段的正文和公式编号。')
    const check = texParagraph({ ...block, text: next }, labels)
    if (check.kind !== kind || check.body !== edited || check.issue)
      throw Error('第 ' + (index + 1) + ' 段含有不支持的命令或格式，请检查正文和引用。')
    changes.push({ index, id: block.id, prior: block.text, next })
  }
  return { projectId: p.id, draftId: d.id, original, baseline: JSON.stringify(d.blocks), changes }
}

export type TexReview = ReturnType<typeof reviewTex>

export function acceptTex(p: Project, review: TexReview, selected: Set<string>) {
  const d = currentDraft(p)
  if (
    p.id !== review.projectId ||
    d.id !== review.draftId ||
    JSON.stringify(d.blocks) !== review.baseline ||
    asTex(p, d) !== review.original
  )
    return
  const changes = review.changes.filter((c) => selected.has(c.id))
  if (
    !changes.length ||
    changes.length !== selected.size ||
    changes.some((c) => d.blocks[c.index]?.id !== c.id || d.blocks[c.index].text !== c.prior)
  )
    return
  snapshot(d, p)
  d.versions[0].label = '导入 TeX 修改前'
  const first = d.blocks[changes[0].index]
  const before: Block = structuredClone(first)
  for (const change of changes) d.blocks[change.index].text = change.next
  if (changes.length === 1) d.lastRewrite = { before, after: structuredClone(first) }
  else delete d.lastRewrite
  delete d.lastInsert
  d.cursor = { blockId: first.id, offset: 0 }
  return first.id
}
