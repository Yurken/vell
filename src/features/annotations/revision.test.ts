import { expect, it } from 'vitest'
import { createProject, currentDraft } from '../../shared/model'
import { createPaper, newNote } from '../workspace/shared'
import { manifest, decodeManifest } from '../backup/shared'
import { restoreVersion } from '../notes/history'
import { applyInsert } from '../writing/insert'
import { copyScope, manuscriptCopy } from '../writing/manuscriptCopy'
import { findAnnotations } from '../search/annotationSearch'
import { insertItem, literalPassages } from '../search/transfer'
import { annotationUses, traceAnnotation } from './trace'
import { applyRevision, reviewTarget } from './revision'

function setup() {
  const p = createProject('双组对照')
  const d = currentDraft(p)
  const paper = createPaper('b'.repeat(64), '样本组.pdf', 42)
  p.papers = [paper]
  const source = { paperId: paper.id, page: 2, quote: '', rect: { x: 0.21, y: 0.24, w: 0.44, h: 0.26 } }
  const mark = { id: '私有标注编号', source, note: '校对 A 组 31 μm' }
  paper.annotations = [mark]
  const hits = findAnnotations(paper, '校对')
  const item = literalPassages(p, hits, '校对')[0].item!
  const proposal = insertItem(item)
  expect(proposal.annotation).toMatchObject({ id: mark.id, field: 'note', text: mark.note })
  expect(applyInsert(p, { text: '', items: [proposal] }, d.blocks[0].id)).toBe(true)
  const b = d.blocks[0]
  b.text = '正文采用原来的描述。'
  const note = {
    ...newNote('笔记原来的描述。', structuredClone(source)),
    annotation: structuredClone(proposal.annotation!),
  }
  p.notes.push(note)
  const block = { draftId: d.id, blockId: b.id }
  const target = { noteId: note.id }
  const old = mark.note
  mark.note = '校对 A 组 37 μm'
  return { p, d, b, note, proposal, block, mark, target, old }
}

it('全文检索与批量入稿保留真实锚点，校正之后不再接受旧的预览', () => {
  const { p, proposal, d, b, mark, old } = setup()
  expect(applyInsert(p, proposal, b.id)).toBe(false)
  expect(d.blocks).toHaveLength(1)
  expect(b.annotation?.text).toBe(old)
  expect(b.source?.quote).toBe('')
  expect(annotationUses(p, mark.source.paperId, mark.id).map((row) => row.status)).toEqual([
    'changed',
    'changed',
  ])
})

it('仅确认手写正文会更新核对基准，旧文字与锚点留在历史，无意替换须重新核对', () => {
  const { p, d, b, note, mark, block, old } = setup()
  const plan = reviewTarget(p, block)!
  const before = structuredClone(b)
  expect(applyRevision(p, plan, b.text)).toBeUndefined()
  expect(d.versions[0].blocks[0]).toEqual(before)
  expect(d.lastRewrite?.before).toEqual(before)
  expect(b.text).toBe(before.text)
  expect(b.source).toEqual(before.source)
  expect(b.annotation?.text).toBe(mark.note)
  expect(note.annotation.text).toBe(old)
  expect(traceAnnotation(p, b)?.status).toBe('same')
  expect(applyRevision(p, plan, '不应写入')).toContain('变化')
  expect(d.versions).toHaveLength(1)
})

it('笔记历史与正文独立，修订后从笔记入稿追踪同一标注', () => {
  const { p, d, b, note, mark, target, old } = setup()
  const review = reviewTarget(p, target)!
  expect(applyRevision(p, review, '改写为 37 μm')).toBeUndefined()
  expect(applyInsert(p, { noteId: note.id, text: note.text, source: note.source }, b.id)).toBe(true)
  expect(d.blocks[1].annotation).toEqual(note.annotation)
  expect(d.blocks[1].annotation?.text).toBe(mark.note)
  expect(restoreVersion(p, note.id, note.versions![0].id)).toBe(true)
  expect(note.annotation.text).toBe(old)
  expect(traceAnnotation(p, note)?.status).toBe('changed')
  expect(traceAnnotation(p, d.blocks[1])?.status).toBe('same')
  expect(d.blocks[0].annotation?.text).toBe(old)
})

it('复核后标注、纸面位置、段落引用或笔记有变动时不写入任何结果', () => {
  for (const change of ['mark', 'location', 'citation', 'note', 'project', 'ambiguous']) {
    const { p, d, b, note, mark, block, target } = setup()
    const request = reviewTarget(p, change === 'note' ? target : block)!
    switch (change) {
      case 'mark':
        mark.note = '再校正'
        break
      case 'location':
        mark.source.rect.y += 0.05
        break
      case 'citation':
        b.extraSources = [{ paperId: mark.source.paperId, page: 9, quote: '' }]
        break
      case 'note':
        note.text = '用户刚写的'
        break
      case 'project':
        p.id = '其他项目'
        break
      case 'ambiguous':
        d.blocks.push(structuredClone(b))
        break
    }
    const before = structuredClone(p)
    expect(applyRevision(p, request, '替换')).toContain('变化')
    expect(p).toEqual(before)
  }
})

it('工作区备份保留采纳与版本，独立文稿副本不附上标注原稿、私有编号或历史', () => {
  const { p, d, b, note, target } = setup()
  expect(applyRevision(p, reviewTarget(p, target)!, note.text)).toBeUndefined()
  const archive = manifest({ projects: [p], active: p.id })
  const saved = decodeManifest(archive).projects[0]
  expect(saved.drafts[0].blocks[0].annotation).toEqual(b.annotation)
  expect(saved.notes[0].versions?.[0].annotation).toEqual(b.annotation)
  const out = manuscriptCopy(copyScope(p, d), { pdfs: new Set(), runs: new Set() }, new Map())
  expect(currentDraft(out).blocks[0].text).toBe(b.text)
  expect(JSON.stringify(out)).not.toMatch(/私有标注编号|校对 A 组|标注核对前/)
  for (const data of [{ field: 'other' }, { start: -1 }, { text: 22 }, { id: '' }, { paperId: null }]) {
    const invalid = JSON.parse(archive)
    Object.assign(invalid.projects[0].drafts[0].blocks[0].annotation, data)
    expect(() => decodeManifest(JSON.stringify(invalid))).toThrow()
  }
})
