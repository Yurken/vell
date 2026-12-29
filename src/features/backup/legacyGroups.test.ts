import { expect, it } from 'vitest'
import { currentDraft, emptyWorkspace, type Submission } from '../../shared/model'
import { hasFrozenPapers, submittedMarkdown } from '../submission/citations'
import { saveSubmittedCopy } from '../submission/shared'
import { asMarkdown, references, restoreDraft } from '../writing/shared'
import { replaceCitations } from '../writing/citationEdit'
import { restructure } from '../writing/structure'
import { copyScope, manuscriptCopy } from '../writing/manuscriptCopy'
import { legacyPlan, type Legacy } from './legacy'
import { copies, decodeManifest, manifest } from './shared'

const pdfId = 'a'.repeat(64)
const pdf = {
  pdfId,
  pdfName: '模型.pdf',
  pdfSize: '88',
  title: '模型研究',
  year: '2024',
  doi: '10.1234/example',
}
const bibtex = '@article{Model, title={模型研究},year={2024},author={甲},doi={10.1234/example}}'
const main =
  '\\documentclass{article}\n\\begin{document}\n\\section{背景}\n参照\\cite{Model}。\n\n复核。\n\\section*{结论}\n结束。\n\\end{document}'

function report(rows: Legacy['rows']): Legacy {
  return {
    rows,
    counts: Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values.length])),
    bytes: 100,
    edition: 'com.researchcopilot.desktop',
    token: 'local',
  }
}

const sample = () =>
  report({
    research_interests: [
      { id: 'p', topic: '检索' },
      { id: 'q', topic: '医学' },
      { id: 'r', topic: '召回', parent_id: 'p' },
    ],
    papers: [{ id: 'doc', research_interest_id: 'r', ...pdf }],
    paper_notes: [{ id: 'ann', paper_id: 'doc', page: '2', content: '核对数字', highlight_text: '10 人' }],
    knowledge_notes: [{ id: 'n', research_interest_id: 'q', title: '问卷', content: '抽样' }],
    writing_drafts: [{ id: 'd', project_name: '手稿', research_interest_id: 'q', main_tex: main, bibtex }],
    writing_versions: [{ id: 'v', draft_id: 'd', main_tex: '早期正文' }],
    experiment_records: [{ id: 'x', title: '复测' }],
    experiment_snapshots: [{ id: 'snap', experiment_id: 'x', title: '复测快照' }],
    submissions: [{ id: 's', title: '旧稿送审' }],
    review_comments: [{ id: 'c', submission_id: 's', content: '检查' }],
  })

it('预览按顶层归属，保留未分组材料；跨项目共用 PDF 但不带出批注，切回单项目不改旧库', () => {
  const raw = sample()
  const before = structuredClone(raw)
  const plan = legacyPlan(raw)
  const [a, b, rest] = plan.projects
  expect(plan.projects.map((p) => p.name)).toEqual(['检索', '医学', '小妍 · 未分组'])
  expect(plan.legacy.mapped).toBe(12)
  expect(a.topics?.[1].parentId).toBe('xy-topic-p')
  expect(a.notes[0].source).toMatchObject({ paperId: pdfId, page: 2 })
  expect(b.papers[0].id).toBe(pdfId)
  expect(b.papers[0].annotations).toBeUndefined()
  expect(b.notes[0].text).toContain('问卷')
  expect(rest.runs.map((r) => r.name)).toEqual(['复测', '复测 · 快照 · 复测快照'])
  expect(rest.submissions[0].comments[0].text).toBe('检查')
  const restored = decodeManifest(manifest(plan))
  expect(restored.files).toEqual([{ id: pdfId, size: 88 }])
  expect(currentDraft(restored.projects[1]).versions.some((v) => v.blocks[0].text === main)).toBe(true)
  expect(legacyPlan(raw, false).projects).toHaveLength(1)
  expect(raw).toEqual(before)
})

it('同名主题分别预览，循环、失去上级、失去归属的行保留在未分组，跨主题 Wiki 不误连', () => {
  const plan = legacyPlan(
    report({
      research_interests: [
        { id: 'a', topic: '分析' },
        { id: 'b', topic: '分析' },
        { id: 'c', topic: '循环', parent_id: 'c' },
        { id: 'd', topic: '孤立', parent_id: 'gone' },
      ],
      wiki_pages: [
        { id: 'one', title: '正文', research_interest_id: 'a' },
        { id: 'two', title: '原则', research_interest_id: 'b' },
        { id: 'three', title: '原则', research_interest_id: 'a' },
      ],
      wiki_page_links: [{ id: 'w', from_page_id: 'one', to_page_id: 'two' }],
      wiki_page_revisions: [{ id: 'vv', page_id: 'two', content: '旧原则' }],
      knowledge_notes: [{ id: 'n', research_interest_id: 'missing', title: '无归属' }],
    }),
  )
  const {
    projects: [a, b, rest],
  } = copies(emptyWorkspace(), plan)
  expect(a.name).not.toBe(b.name)
  expect(a.notes[0].wikiTargets).toBeUndefined()
  expect(a.notes[0].ambiguousLinks).toContain('原则')
  expect(b.notes[0].versions?.[0].text).toContain('旧原则')
  expect(rest.notes[0].text).toContain('无归属')
  expect(rest.topics).toHaveLength(2)
})

it('章节和题录进入正文、文稿副本及送审快照，不虚构原句和页码，原始 TeX 可恢复', () => {
  const p = legacyPlan(sample()).projects[1]
  const draft = currentDraft(p)
  expect(draft.blocks.map((b) => b.text)).toEqual(['背景', '参照。', '复核。', '结论', '结束。'])
  expect(draft.blocks.filter((b) => b.section).map((b) => b.text)).toEqual(['背景', '结论'])
  expect(draft.blocks[1].referenceIds).toEqual([pdfId])
  expect(draft.blocks[1].source).toBeUndefined()
  expect(draft.versions.find((v) => v.label)?.blocks.map((b) => b.text)).toEqual([main, bibtex])
  const copy = manuscriptCopy(copyScope(p, draft), { pdfs: new Set(), runs: new Set() }, new Map())
  expect(currentDraft(copy).blocks[1].referenceIds).toEqual([pdfId])
  expect(references(copy, currentDraft(copy))[0]).toMatchObject({ id: pdfId, bibKey: 'Model' })
  p.papers = []
  expect(asMarkdown(p, draft)).toContain('参照。 [模型研究]')
  const s: Submission = {
    id: 's',
    draftId: draft.id,
    venue: '期刊',
    deadline: '',
    status: '准备中',
    comments: [],
  }
  expect(saveSubmittedCopy(s, draft, p)).toBe(true)
  const frozen = s.snapshot!
  expect(hasFrozenPapers(frozen)).toBe(true)
  expect(hasFrozenPapers({ ...frozen, papers: [] })).toBe(false)
  expect(restructure(p, draft.blocks[2].id, 'merge').error).toBeUndefined()
  const target = draft.blocks[1]
  expect(replaceCitations(p, draft, target, [], undefined, [pdfId])).toBe(true)
  expect(target.referenceIds).toBeUndefined()
  expect(submittedMarkdown(frozen)).toContain('参照。 [模型研究]')
  expect(submittedMarkdown(frozen)).not.toMatch(/第 \d+ 页/)
  expect(references(p, restoreDraft(frozen))[0].bibKey).toBe('Model')
})
