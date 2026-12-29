import { expect, it } from 'vitest'
import { createProject, currentDraft } from '../../shared/model'
import { decodeManifest, manifest } from '../backup/shared'
import { receivedManuscript } from '../backup/receiveManuscript'
import { route } from '../imports/files'
import { sharePaper } from '../workspace/globalPapers'
import { paperFields } from '../tools/packageFields'
import { packageScope } from '../tools/packageScope'
import { makeSnapshot, restoreDraft } from '../writing/shared'
import { asBib } from '../writing/texWriter'
import { draftReference, saveReference } from '../writing/draftReference'
import { copyScope, manuscriptCopy } from '../writing/manuscriptCopy'
import { parseBibliography } from './bibliography'
import { validBib } from './bibMetadata'
import { addCandidates, pairPdf } from './records'
import { readBibliographyFile } from './useBibliographyFile'
import { mergeEntries, mergePlan } from './merge'
const paperId = 'a'.repeat(64)
const file = { id: paperId, name: 'Private.pdf', size: 90 }
const article = String.raw`@article{Lin-2025,title={A {B}},author={Lin},journal={Systems \& Science},year={2025},date={2025-09},volume=7,number=2,pages={12--19},issn={1000-1000},publisher={A \& B},abstract={PRIVATE},keywords={PRIVATE},file={/Users/PRIVATE/file.pdf},note={PRIVATE},doi={10.1234/ref}}`
const zotero = {
  type: 'paper-conference',
  title: 'A &amp; B',
  id: 'http://zotero.org/users/local/PRIVATE/items/413',
  'citation-key': 'Lin_2024',
  'container-title': 'ICML',
  page: '100–113',
  volume: 8,
  issue: 2,
  DOI: 'https://doi.org/10.1234/abc',
  publisher: 'PMLR',
  URL: 'https://data.example.com/paper?token=PRIVATE',
  author: [{ given: 'Bo', family: 'Lin' }, { literal: 'The Consortium' }],
  issued: { 'date-parts': [[2024, 6, 9]] },
  abstract: 'Summary',
  keyword: 'reading',
  note: 'PRIVATE',
  file: '/Users/PRIVATE/notes.pdf',
  attachments: [{ path: 'C:\\PRIVATE\\file.pdf' }],
}
function cited(raw: string) {
  const p = createProject('课题')
  addCandidates(p, parseBibliography(raw))
  expect(pairPdf(p, p.candidates![0].id, file)).toBe('')
  const d = currentDraft(p)
  d.blocks[0].source = { paperId, page: 1, quote: '原文' }
  return { p, d }
}
it('跨项目取用与资料包回写只带公共出版字段，拒绝无效的附件和本地路径', () => {
  const { p } = cited(
    '@book{Test,title={Book},publisher={ACME},pages={1--8},file={/Users/x/Private.pdf},note={个人备注},address={存放于 /Users/abc/Private.pdf},url={file:///private/book}}',
  )
  const original = p.papers[0]
  const copy = sharePaper(original)
  const out = paperFields(original, packageScope(p, false), '原文/Private.pdf')
  expect(copy.bib).toEqual({ type: 'book', fields: { publisher: 'ACME', pages: '1--8' } })
  expect(out.bib).toEqual(copy.bib)
  expect(JSON.stringify(out)).not.toMatch(/Private|个人备注|\/Users\//)
  copy.bib!.fields.pages = '修订'
  expect(original.bib?.fields.pages).toBe('1--8')
  original.bib!.fields.attachment = '/Users/x/Private.pdf'
  expect(paperFields(original, packageScope(p, false), '').bib).toBeUndefined()
})
it('BibTeX 类型、卷期和页码随配对、快照、草稿修改及再导入保留', () => {
  const { p, d } = cited(article)
  const copy = restoreDraft(makeSnapshot(d, p))
  const base = draftReference(p, d, paperId)!
  expect(
    saveReference(p, base, {
      ...base.reference,
      title: '新题名',
      venue: '新刊名',
      year: '2020',
      bib: undefined,
    }),
  ).toBe(true)
  p.papers[0].bib!.fields.pages = '99'
  const old = asBib(p, copy),
    current = asBib(p, d)
  expect(old).toContain('@article{Lin-2025,')
  expect(old).toContain('journal = {Systems \\& Science}')
  expect(old).toContain('date = {2025-09}')
  expect(current).toContain('journal = {新刊名}')
  expect(current).not.toContain('2025-09')
  for (const text of [old, current]) {
    expect(text).not.toMatch(/PRIVATE|file\s*=|note\s*=|abstract\s*=|keywords\s*=/i)
    expect(parseBibliography(text)[0].bib).toMatchObject({
      type: 'article',
      fields: { volume: '7', number: '2', pages: '12--19', publisher: 'A & B', issn: '1000-1000' },
    })
  }
})
it('Zotero CSL JSON 支持拖入、作者与团体、日期和文集，丢弃附件及私人字段', async () => {
  const raw = JSON.stringify([zotero])
  expect(route(['zotero.JSON'])).toBe('references')
  const [item] = await readBibliographyFile(new File([raw], 'zotero.json'))
  expect(item).toMatchObject({
    title: 'A & B',
    authors: 'Lin, Bo and The Consortium',
    year: '2024',
    venue: 'ICML',
    doi: '10.1234/abc',
    bibKey: 'Lin_2024',
    abstract: 'Summary',
    tags: 'reading',
    bib: {
      type: 'inproceedings',
      fields: {
        pages: '100–113',
        volume: '8',
        number: '2',
        date: '2024-06-09',
        publisher: 'PMLR',
        booktitle: 'ICML',
      },
    },
  })
  expect(JSON.stringify(item)).not.toContain('PRIVATE')
  const { p, d } = cited(raw)
  const text = asBib(p, d)
  expect(text).toContain('@inproceedings{Lin_2024,')
  expect(text).not.toMatch(/PRIVATE|Summary|reading|howpublished/)
  expect(parseBibliography(text)[0].bib).toEqual(item.bib)
})
it('普通 JSON、伪装扩展名和格式错误的混合条目不能部分导入', async () => {
  for (const data of [
    '{}',
    '[]',
    '{',
    '{"files":[]}',
    JSON.stringify([zotero, { type: 'attachment' }]),
    article,
  ]) {
    await expect(readBibliographyFile(new File([data], 'zotero.json'))).rejects.toThrow('CSL JSON')
  }
  expect(() => parseBibliography(JSON.stringify(Array(5001).fill({ type: 'book', title: 'A' })))).toThrow(
    '5,000',
  )
})
it('文集、专著和学位论文维持原条目类型，旧书目继续以 misc 导出', () => {
  for (const type of [
    'book',
    'incollection',
    'inproceedings',
    'phdthesis',
    'mastersthesis',
    'techreport',
    'unpublished',
  ]) {
    const { p, d } = cited(
      '@' + type + '{Ref,title={A},editor={Smith},school={X},edition={4},isbn={978-1},chapter=3}',
    )
    const output = asBib(p, d)
    expect(output).toContain('@' + type + '{Ref,')
    expect(output).not.toContain('author =')
    expect(parseBibliography(output)[0].bib).toMatchObject({
      type,
      fields: { editor: 'Smith', school: 'X', isbn: '978-1', edition: '4', chapter: '3' },
    })
    delete p.papers[0].bib
    expect(asBib(p, d)).toContain('@misc{Ref,')
  }
})
it('纯题录通过可编辑副本与再次接收入稿，无虚构页码或私有元数据', () => {
  const { p, d } = cited(article)
  delete d.blocks[0].source
  d.blocks[0].referenceIds = [paperId]
  for (const include of [true, false]) {
    const copy = manuscriptCopy(
      copyScope(p, d),
      { pdfs: new Set(include ? [paperId] : []), runs: new Set() },
      new Map(),
    )
    const raw = manifest({ active: copy.id, projects: [copy] })
    expect(raw).not.toContain('PRIVATE')
    const saved = receivedManuscript(decodeManifest(raw).projects)!
    expect(saved.papers).toHaveLength(include ? 1 : 0)
    const draft = currentDraft(saved)
    expect(draft.blocks[0].referenceIds).toEqual([paperId])
    expect(draft.blocks[0].source).toBeUndefined()
    expect(asBib(saved, draft)).toBe(asBib(p, d))
    copy.drafts[0].blocks[0].referenceIds = ['d'.repeat(64)]
    expect(receivedManuscript([copy])).toBeUndefined()
  }
})
it('批量核对时可保留已编辑题名，显式选择导入的出版信息', () => {
  const { p } = cited(article)
  const existing = p.papers[0]
  existing.title = '手工标题'
  const incoming = { ...parseBibliography(article)[0], id: 'incoming' }
  incoming.bib!.fields.volume = '10'
  const plan = mergePlan(existing, incoming)
  plan.bib = incoming.id
  expect(mergeEntries(p, existing.id, incoming, plan)).toBe('')
  expect(existing.title).toBe('手工标题')
  expect(existing.bib?.fields.volume).toBe('10')
})
it('受信字段是纯文本，既不执行宏，也不接受任意类型、字段名或路径', () => {
  const { p, d } = cited(
    String.raw`@article{Ref,title={A \& \% \textasciitilde{} \textbackslash{}},publisher={\input{evil}},url={file:///PRIVATE},file={D:/PRIVATE/file.pdf}}`,
  )
  const text = asBib(p, d)
  expect(text).not.toMatch(/\\input|PRIVATE|file\s*=/)
  expect(parseBibliography(text)[0].title).toBe(p.papers[0].title)
  for (const bib of [
    { type: 'article', fields: { file: 'x' } },
    { type: 'article', fields: { pages: 3 } },
    { type: 'article', fields: { url: 'file:///tmp/test' } },
    { type: 'ar{t}', fields: {} },
    { type: 'article', fields: {}, note: 'PRIVATE' },
  ])
    expect(validBib(bib)).toBe(false)
})
