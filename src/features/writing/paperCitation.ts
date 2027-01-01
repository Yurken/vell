import type { Draft, Paper, Project } from '../../shared/model'
import { formatBib } from '../library/bibMetadata'
import { datedTitle, doiKey, titleKey } from '../library/citationIdentity'
import { validBibKey } from '../library/keys'
import { mainFile } from './texFiles'
import { expandTex } from './texPreview'
import { bibEntries, texPaperIndex, type TexReference } from './texReferences'
import { escapeTex } from './texSyntax'
import { sourceView } from './texWriter'

type PaperRequest = { paperId: string; bibFile?: string; citationKey?: string }

function linkedFiles(d: Draft, raw: string) {
  const { commands, lookup } = expandTex(d, raw)
  const names = new Set<string>()
  const reserved: string[] = []
  for (const c of commands) {
    if (c.name === 'end' && c.value === 'document') break
    if (c.name === 'nocite') for (const key of c.value.split(',')) reserved.push(key.trim().toLowerCase())
    if (c.name !== 'bibliography' && c.name !== 'addbibresource') continue
    const paths = c.name === 'bibliography' ? c.value.split(',') : [c.value]
    for (const path of paths) names.add(lookup(path, '.bib', mainFile(d)).name)
  }
  return { files: [...names], reserved }
}

// Do not turn a private PDF identifier into a public citation key. Also reserve
// unresolved keys, otherwise adding one entry could silently bind earlier uses.
function newKey(paper: Paper, entries: TexReference[], reserved: string[]) {
  const author = paper.authors
    .split(/\s+and\s+|[;,，；]/i)[0]
    .trim()
    .split(/\s+/)
    .at(-1)!
  const stem = author.replace(/[^a-zA-Z]/g, '').slice(0, 32) || 'ref'
  const base = validBibKey(paper.bibKey) ?? stem + (paper.year.match(/\d{4}/)?.[0] ?? '')
  const taken = new Set(reserved)
  for (const row of entries) taken.add(row.key.toLowerCase())
  let key = base
  for (let i = 2; taken.has(key.toLowerCase()); i++) {
    const suffix = '-' + i
    key = base.slice(0, 80 - suffix.length) + suffix
  }
  return key
}

export function paperReference(
  p: Project,
  d: Draft,
  target: PaperRequest,
  index: { entries: TexReference[]; warnings: string[] },
  remote: boolean,
) {
  const paper = p.papers.find((f) => f.id === target.paperId)
  if (!paper) throw Error('项目中没有该原文。')
  if (index.warnings.length) throw Error(index.warnings[0])
  const { files, reserved } = linkedFiles(d, sourceView(p, d, undefined, remote).text)
  if (!files.length) throw Error('请先在文稿中用 \\bibliography 或 \\addbibresource 关联书目文件。')
  if (target.bibFile && !files.includes(target.bibFile)) throw Error('请选择文稿已关联的 .bib 文件。')
  const rows = index.entries.filter((row) => !row.missing && /\.bib$/i.test(row.file))
  const doi = doiKey(paper)
  const matches = rows.filter((row) => row.paperId === paper.id)
  const exact = matches.filter((row) => row.matchedBy === 'doi')
  const best = exact.length ? exact : matches
  if (best.length) {
    if (best.length > 1) throw Error('同一原文匹配到多条书目，请先核对重复项。')
    const entry = best[0]
    if (!files.includes(entry.file)) throw Error('该文献在 ' + entry.file + ' 中，请先在文稿中关联这份书目。')
    if (target.bibFile && target.bibFile !== entry.file)
      throw Error('该文献已在 ' + entry.file + ' 中，请沿用已有书目。')
    if (target.citationKey && target.citationKey !== entry.key) throw Error('该引用键与原文不匹配。')
    return { entry, files: [entry.file] }
  }

  // A duplicate key, unnumbered record, or conflicting DOI is a reason to
  // ask for a correction, never a reason to append a near-duplicate.
  const title = titleKey(paper)
  if (
    rows.some(
      (row) =>
        (doi && doiKey(row) === doi) ||
        (title &&
          titleKey(row) === title &&
          (!paper.year || !row.year || datedTitle(row) === datedTitle(paper))),
    )
  )
    throw Error('有相似或重复的书目，请核对 DOI、题名、年份和引用键。')
  if (target.citationKey) throw Error('该引用键尚未关联此原文，请核对书目。')
  if (index.entries.some((row) => row.generated && row.paperId === paper.id))
    throw Error('文稿已自动生成这篇文献的引用，请在已有段落中管理。')
  if (!title || (!/^10\.\d{4,9}\/\S+$/.test(doi) && !/^\d{4}$/.test(paper.year.trim())))
    throw Error('请补全题名，以及 DOI 或出版年份。')
  if (remote && !target.bibFile) throw Error('未找到匹配书目。若需新增，请明确提供已关联的 bibFile。')
  const file = target.bibFile ?? files[0]
  const key = newKey(paper, index.entries, reserved)
  const record = formatBib(paper, key, escapeTex)
  const [entry] = bibEntries({ name: file, text: record })
  if (!entry || texPaperIndex(p.papers).match(entry)?.paperId !== paper.id)
    throw Error('无法唯一匹配这篇文献，请核对文献库里的 DOI、题名和年份。')
  return { entry, files, record }
}
