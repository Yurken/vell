import { describe, it, expect } from 'vitest'
import { createProject, emptyWorkspace, type Source } from '../../shared/model'
import { paperImpact } from '../library/paperImpact'
import { removePaper } from '../library/removal'
import { indexNotes, bindLink, needsChoice } from '../notes/links'
import { parseGuide } from '../reader/guide/guide'
import sample from '../reader/guide/sample.json?raw'
import { timeline } from '../research/timeline'
import { createPaper, newNote } from './shared'
import { sharedLibrary, addPaper, readingCopies, projectNames } from './globalPapers'
import { bringReading, previewReading, type ReadingPreview } from './readingTransfer'

const pdf = 'a'.repeat(64)
const other = 'b'.repeat(64)
const s: Source = { paperId: pdf, page: 7, quote: 'checked excerpt', start: 4, end: 19 }
const all = (r: ReadingPreview) => new Set(r.items.filter((i) => !i.skip).map((i) => i.key))
function setup() {
  const w = emptyWorkspace()
  const target = w.projects[0]
  const origin = createProject('来源项目')
  const paper = createPaper(pdf, 'Study.pdf', 100)
  paper.page = 7
  paper.zoom = 135
  paper.scroll = 0.56
  paper.spread = true
  paper.authors = 'Li Hua'
  paper.tags = 'PRIVATE 标签'
  paper.screening = { status: 'excluded', reason: 'PRIVATE 原因' }
  paper.method = 'PRIVATE 评议'
  paper.annotations = [{ id: 'mark', source: { ...s }, note: '人工备注', kind: 'underline', color: 'green' }]
  paper.studies = [
    {
      id: 'PRIVATE 对话',
      created: 40,
      model: 'PRIVATE 模型',
      task: '精读',
      start: 6,
      count: 2,
      paperId: pdf,
      text: '阶段结论',
    },
  ]
  origin.papers = [paper]
  w.projects.push(origin)
  const note = newNote('---\ntitle: PRIVATE 标题\nauthor: PRIVATE 作者\n---\n# 结论\n证据已核对', { ...s })
  note.fileName = 'PRIVATE 原文件.md'
  note.versions = [{ id: 'old', text: 'PRIVATE 旧版', created: 3 }]
  Object.assign(note.source!, { extra: 'PRIVATE 扩展' })
  origin.notes = [note]
  return { w, target, origin, paper, note }
}

describe('shared bibliography', () => {
  it('disambiguates identically named projects without exposing IDs', () => {
    const names = projectNames([createProject('记录'), createProject('来源'), createProject('记录')])
    expect([...names.values()]).toEqual(['记录（1）', '来源', '记录（2）'])
  })
  it('filters each bibliography before merging copies by exact file identity', () => {
    const { w, target, origin, paper } = setup()
    const local = addPaper(target, paper)
    local.title = '本地著录'
    local.authors = '王'
    expect(sharedLibrary(w)).toHaveLength(1)
    expect(sharedLibrary(w)[0].matches).toHaveLength(2)
    expect(sharedLibrary(w, 'LI HUA')[0].paper).toBe(paper)
    expect(sharedLibrary(w, '王')[0].paper).toBe(local)
    expect(sharedLibrary(w, '来源项目')[0].projects).toEqual([origin.name])
    expect(sharedLibrary(w, 'PRIVATE 评议')).toEqual([])
    expect(local).toMatchObject({ page: 1, zoom: 100, scroll: 0, method: '' })
    expect(local.annotations).toBeUndefined()
    expect(local.studies).toBeUndefined()
    expect(target.notes).toEqual([])
    expect(readingCopies(w).get(pdf)).toEqual([{ project: origin, paper }])
    removePaper(target, pdf)
    expect(sharedLibrary(w, '本地著录')[0].matches[0].removed).toBe(true)
    expect(addPaper(target, paper)).toBe(local)
    removePaper(origin, pdf)
    expect(readingCopies(w).has(pdf)).toBe(false)
    expect(sharedLibrary(w, 'Li Hua')).toEqual([])
  })
})

describe('explicit reading transfer', () => {
  it('keeps diagram data and the selected crop separate from a matching plain study', async () => {
    const { target, origin, paper } = setup()
    const plain = paper.studies![0]
    plain.count = 1
    const guide = parseGuide(sample)
    const figure = {
      data: JSON.stringify(guide),
      origin: 'import' as const,
      rect: { x: 0.1, y: 0.2, w: 0.5, h: 0.3 },
    }
    Object.assign(figure, { extra: 'PRIVATE 扩展' })
    Object.assign(figure.rect, { extra: 'PRIVATE 标记' })
    const item = { ...plain, id: 'diagram', figure }
    guide.nodes[0].bbox = [0, 0, 200, 200]
    paper.studies!.push(
      item,
      { ...item, id: 'duplicate' },
      { ...item, id: 'crop', figure: { ...figure, rect: { ...figure.rect, y: 0.4 } } },
      { ...item, id: 'revised', figure: { ...figure, data: JSON.stringify(guide) } },
      { ...plain, id: 'translation', task: '翻译', language: '中文', count: 2 },
    )
    const review = await previewReading(target, origin, pdf)
    const rows = review.items.filter((r) => r.kind === 'studies' && !r.skip)
    expect(rows).toHaveLength(5)
    expect(rows.find((r) => r.key === 's:diagram')?.source.rect).toEqual({ x: 0.1, y: 0.2, w: 0.5, h: 0.3 })
    const selected = new Set(rows.map((r) => r.key))
    expect(bringReading(target, origin, review, selected)).toMatchObject({ count: 5 })
    const studies = target.papers[0].studies!
    const copies = studies.filter((r) => r.figure)
    expect(copies).toHaveLength(3)
    expect(copies[0].figure!.data).toBe(figure.data)
    expect(copies[1].figure!.rect.y).toBe(0.4)
    expect(parseGuide(copies[2].figure!.data)).toEqual(guide)
    expect(JSON.stringify(studies)).not.toContain('PRIVATE')
    expect(
      (await previewReading(target, origin, pdf)).items.filter((r) => r.kind === 'studies' && !r.skip),
    ).toHaveLength(0)
    const categories = timeline(target)
      .filter((r) => r.hit.studyId)
      .map((r) => r.hit.category)
    expect(categories).toEqual(['精读 · 第 6 页', ...Array(3).fill('架构图解 · 第 6 页'), '翻译 · 第 6–7 页'])
    expect(paperImpact(target, pdf)[0].items).toEqual(categories)
    copies[0].figure!.rect.y = 0.3
    expect(figure.rect.y).toBe(0.2)
  })
  it('isolates current note bodies, mark styles, retained answers and chosen progress', async () => {
    const { target, origin, paper, note } = setup()
    note.title = '实验结论'
    note.pinned = true
    const assumption = { ...s, page: 1, quote: '假设' }
    note.premises = [{ source: { ...assumption }, scope: '第二节' }]
    Object.assign(note.premises[0].source, { extra: 'PRIVATE 扩展' })
    Object.assign(paper.annotations![0], { privateData: 'PRIVATE' })
    origin.notes.push(newNote('PRIVATE unrelated', { ...s, paperId: other }))
    paper.annotations!.push({ id: 'foreign', note: 'PRIVATE unrelated', source: { ...s, paperId: other } })
    paper.studies!.push({ ...paper.studies![0], id: 'other', paperId: other })
    const before = structuredClone(origin)
    const review = await previewReading(target, origin, pdf)
    expect(review.items).toHaveLength(4)
    expect(bringReading(target, origin, review, all(review))).toMatchObject({ count: 4, added: true })
    const copy = target.papers[0]
    expect(copy).toMatchObject({ page: 7, zoom: 135, scroll: 0.56, spread: true })
    expect(copy.studies![0].id).not.toBe(paper.studies![0].id)
    expect(copy.annotations).toEqual([
      { id: expect.any(String), source: s, note: '人工备注', kind: 'underline', color: 'green' },
    ])
    expect(copy.annotations![0].id).not.toBe('mark')
    expect(target.notes[0]).toEqual({
      id: expect.any(String),
      source: s,
      title: '实验结论',
      premises: [{ source: assumption, scope: '第二节' }],
      text: '# 结论\n证据已核对',
      modified: expect.any(Number),
    })
    expect(target.notes[0].id).not.toBe(note.id)
    expect(JSON.stringify(target)).not.toContain('PRIVATE')
    copy.annotations![0].source.page = 1
    copy.studies![0].text = '改动'
    target.notes[0].source!.quote = '改动'
    target.notes[0].premises![0].source.quote = '改动'
    expect(origin).toEqual(before)
  })
  it('带入同一摘录下不同标题及仅有标题的笔记，确认前改名需重新选择', async () => {
    const { target, origin, note } = setup()
    origin.notes.push(
      { ...newNote(note.text, s), title: '' },
      { ...newNote(note.text, s), title: '补充' },
      { ...newNote('', s), title: '待复核' },
    )
    const review = await previewReading(target, origin, pdf)
    const selected = new Set(review.items.filter((i) => i.kind === 'notes' && !i.skip).map((i) => i.key))
    expect(selected.size).toBe(3)
    note.title = '更名'
    expect(bringReading(target, origin, review, selected)).toContain('变化')
    delete note.title
    expect(bringReading(target, origin, review, selected)).toMatchObject({ count: 3 })
    expect(target.notes.map((n) => n.title)).toEqual([undefined, '补充', '待复核'])
  })
  it('never restores, adds or overwrites a file for an invalid, stale or empty selection', async () => {
    const { target, origin, paper } = setup()
    const review = await previewReading(target, origin, pdf)
    const otherTarget = createProject('其他项目')
    expect(bringReading(target, origin, review, new Set())).toContain('变化')
    expect(bringReading(otherTarget, origin, review, all(review))).toContain('变化')
    expect(bringReading(target, structuredClone(origin), review, all(review))).toContain('变化')
    paper.annotations![0].note = '更新'
    expect(bringReading(target, origin, review, all(review))).toContain('变化')
    expect(target.papers).toEqual([])
    expect(otherTarget.papers).toEqual([])
    await expect(previewReading(target, target, pdf)).rejects.toThrow()
    await expect(previewReading(target, origin, other)).rejects.toThrow()
    const copy = addPaper(target, paper)
    copy.size++
    removePaper(target, pdf)
    expect(bringReading(target, origin, review, all(review))).toContain('变化')
    expect(target.papers).toHaveLength(0)
    expect(target.removedPapers).toHaveLength(1)
  })
  it('restores local metadata, topics, progress and marks before adding selected studies', async () => {
    const { target, origin, paper } = setup()
    const local = addPaper(target, paper)
    local.title = '本地题名'
    local.page = 5
    local.annotations = [{ id: 'local', source: s, note: '本地批注' }]
    target.topics = [{ id: 'topic', name: '本地主题', entryIds: [pdf] }]
    removePaper(target, pdf)
    const review = await previewReading(target, origin, pdf)
    expect(all(review).size).toBe(2)
    const only = new Set(review.items.filter((i) => i.kind === 'studies').map((i) => i.key))
    expect(bringReading(target, origin, review, only)).toMatchObject({ restored: true, count: 1 })
    expect(target.papers[0]).toBe(local)
    expect(local.page).toBe(5)
    expect(local.title).toBe('本地题名')
    expect(local.annotations).toEqual([{ id: 'local', source: s, note: '本地批注' }])
    expect(local.studies).toHaveLength(1)
    expect(target.notes).toHaveLength(0)
    expect(target.topics[0].entryIds).toEqual([pdf])
    expect(bringReading(target, origin, review, only)).toContain('变化')
  })
  it('skips copied, edited and deleted notes and deduplicates records in one batch', async () => {
    const { target, origin, paper } = setup()
    paper.annotations!.push({ ...paper.annotations![0], id: 'duplicate' })
    paper.studies!.push({ ...paper.studies![0], id: 'duplicate' })
    const review = await previewReading(target, origin, pdf)
    expect(all(review).size).toBe(4)
    bringReading(target, origin, review, all(review))
    target.notes[0].text = '保留修订'
    expect(all(await previewReading(target, origin, pdf)).size).toBe(0)
    target.deletedNotes = [{ note: target.notes.pop()!, position: 0, deleted: 100 }]
    expect(all(await previewReading(target, origin, pdf)).size).toBe(0)
  })
  it('re-links only selected unambiguous notes and never captures a local title by accident', async () => {
    const { target, origin, note } = setup()
    const local = newNote('# 细节')
    const links = newNote('[[细节]] [[结论]]')
    target.notes = [local, links, newNote('# 未带入'), newNote('# 同名')]
    const selected = newNote('# 细节', { ...s, page: 8 })
    const privateNote = newNote('# 未带入')
    note.text = '# 结论\n[[细节]] [[未带入]] [[同名]]'
    bindLink(note, '细节', selected.id)
    origin.notes.push(selected, privateNote, newNote('# 同名'), newNote('# 同名'))
    const review = await previewReading(target, origin, pdf)
    bringReading(target, origin, review, all(review))
    const index = indexNotes(target.notes)
    const [copy, detail] = target.notes
    expect(index.resolve(copy, '细节')).toEqual([detail])
    expect(index.resolve(links, '细节')).toEqual([local])
    expect(index.resolve(links, '结论')).toEqual([])
    for (const title of ['未带入', '同名']) {
      expect(needsChoice(copy, title)).toBe(true)
      expect(index.resolve(copy, title)).toEqual([])
    }
  })
})

it('跨项目只关联同时选中的笔记与当前标注，换用新编号且不传历史或隐藏字段', async () => {
  for (const mode of ['both', 'note', 'stale', 'local']) {
    const { origin, target, paper, note } = setup()
    const mark = paper.annotations![0]
    note.annotation = {
      id: mark.id,
      paperId: pdf,
      field: 'note',
      text: mode === 'stale' ? 'PRIVATE 过期文字' : mark.note,
    }
    Object.assign(note.annotation, { hidden: 'PRIVATE 隐藏字段' })
    if (mode === 'local') {
      const local = addPaper(target, paper)
      local.annotations = [{ ...mark, id: '已有标注' }]
    }
    const preview = await previewReading(target, origin, pdf)
    const selected = new Set(
      preview.items
        .filter((i) => !i.skip && (i.kind === 'notes' || (mode !== 'note' && i.kind === 'annotations')))
        .map((i) => i.key),
    )
    expect(bringReading(target, origin, preview, selected)).toMatchObject({ count: selected.size })
    const copy = target.notes[0]
    if (mode === 'both') {
      expect(copy.annotation).toEqual({
        ...note.annotation,
        hidden: undefined,
        id: target.papers[0].annotations![0].id,
      })
      expect(copy.annotation!.id).not.toBe(mark.id)
    } else expect(copy.annotation).toBeUndefined()
    expect(JSON.stringify(copy)).not.toContain('PRIVATE')
  }
})
