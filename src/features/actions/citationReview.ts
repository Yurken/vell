import type { Project } from '../../shared/model'
import type { Args } from '../mcp/access'
import { texCommands } from '../writing/texReferences'
import { draftFileText } from '../writing/texWriter'
import { readTexFile } from '../writing/texFiles'
import type { insertTexCitation } from '../writing/texCitation'

// The card shows the actual resolved key and the exact public BibTeX payload
// from a dry run, including key collisions resolved by the writer.
export function citationReview(p: Project, copy: Project, args: Args, output: unknown) {
  const result = output as ReturnType<typeof insertTexCitation>
  const draft = p.drafts.find((d) => d.id === result.draftId)!
  const paper = p.papers.find((f) => f.id === result.paperId)
  const fields: [string, string][] = [
    ['文稿', draft.title],
    ['文件名', result.fileName],
  ]
  if (paper) fields.push(['文献', paper.title])
  fields.push(['插入位置前的原文', String(args.afterText)], ['引用键', result.citationKey])
  const next = copy.drafts.find((d) => d.id === draft.id)!
  if (result.merged) {
    const text = draftFileText(copy, next, result.fileName)
    const command = texCommands(text).find((cmd) => cmd.end === result.cursor)
    if (command) fields.push(['合并后', text.slice(command.start, command.end)])
  }
  if (result.bibFile) {
    fields.push([result.added ? '追加到' : '沿用书目', result.bibFile])
    if (result.added) {
      const prefix = readTexFile(draft, result.bibFile).length
      fields.push(['新增书目', readTexFile(next, result.bibFile).slice(prefix).trim()])
    }
  }
  const description = (result.merged ? '合并到已有引用。' : '在原文后插入引用。') + '保存修改前的文稿版本。'
  return { fields, description }
}
