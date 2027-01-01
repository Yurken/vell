import { expect, test } from 'vitest'
import { createProject, paperTab, type Project, type Source } from '../../shared/model'
import { compose, materialIssue } from '../assistant/shared'
import { locatePapers, readLocation } from '../assistant/paperLocations'
import { createPaper, find } from '../workspace/shared'
import { findAnnotations } from './annotationSearch'
import { projectPassages, vectorCorpus, type Passage } from './corpus'
import { forgetSearch, resumeSearch, saveSearch } from './continuation'
import { lexical } from './ranking'
import { resolvePassages } from './resolvePassages'
import { insertItem, literalPassages, materialForQuestion } from './transfer'
import { workspaceSearch } from './workspaceSearch'

function sample() {
  const project = createProject('标注检索')
  const a = createPaper('a', '文献.pdf', 12)
  const b = createPaper('b', '文献.pdf', 12)
  const quote = '观测 A+B[2] 原句'
  const source: Source = { paperId: a.id, quote, page: 6, start: 12, end: 12 + quote.length }
  const rect = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }
  const box: Source = { paperId: a.id, quote: '', page: 6, rect }
  const mark = { id: 'same', source, note: '观测 A+B[2] 私人批注' }
  const area = { id: 'scan', source: box, note: '框选校正 73.2%' }
  a.annotations = [
    mark,
    area,
    { id: 'second', note: area.note, source: { ...box, rect: { ...rect, y: 0.4 } } },
  ]
  b.annotations = [{ id: mark.id, source: { ...source, paperId: b.id }, note: '观测 另一篇' }]
  project.papers = [a, b]
  const matches = (query: string) =>
    literalPassages(project, find(project, query), query).flatMap((row) => row.item ?? [])
  const select = (item: Passage) => ({ ...materialForQuestion(project, item), id: 'temp' })
  return { project, a, b, source, box, area, mark, matches, select }
}

function allProjects(p: Project[], query: string) {
  const scan = workspaceSearch(p, query)
  let next = scan.next()
  while (!next.done) next = scan.next()
  return next.value.items
}

test('普通和跨项目检索按原文与备注分别命中，只有原文匹配时不夹带私人批注', () => {
  const { project, a, source, mark, matches, select } = sample()
  const search = matches('a+b[2]')
  expect(search).toHaveLength(3)
  expect(new Set(search.map((hit) => hit.id)).size).toBe(3)
  const [note, quote] = search
  expect(note.hit).toMatchObject({
    tab: paperTab(a.id),
    annotationId: mark.id,
    annotationField: 'note',
    category: '标注备注 · 文献 · 第 6 页 · #1',
  })
  expect(quote.hit).toMatchObject({
    annotationId: mark.id,
    annotationField: 'quote',
    category: '标注原文 · 文献 · 第 6 页 · #1',
  })
  expect(note.material.text).toBe(mark.note)
  expect(quote.material).toMatchObject({ source, text: source.quote })
  const onlyQuote = matches('原句')
  const across = allProjects([project], '原句')
  expect(onlyQuote).toHaveLength(2)
  expect(across).toHaveLength(2)
  expect(across.map((r) => r.hit.annotationField)).toEqual(['quote', 'quote'])
  expect(new Set(across.map((r) => r.key)).size).toBe(2)
  const selected = select(quote)
  expect(JSON.stringify([onlyQuote, across, selected, insertItem(quote)])).not.toContain('私人批注')
  const { direct, locations } = locatePapers(project, [selected])
  expect(compose('核查', direct, locations)).not.toContain(source.quote)
  expect(readLocation(locations, { id: 'L1' }).result.text).toBe(source.quote)
  expect(compose('核查', [select(note)])).not.toContain('原句')
  expect(materialIssue(project, [selected])).toBeUndefined()
  expect(findAnnotations(a, '  ')).toEqual([])
})

test('框选校正不冒充原句，保留原框和页码，单条和高级入稿均显式禁用附图', () => {
  const { project, a, area, box, matches } = sample()
  const literal = matches('框选校正')
  const ranked = projectPassages(project, 'papers').filter(
    (p) => p.hit.annotationField && p.material.text === area.note,
  )
  expect(ranked.map((p) => p.id)).toEqual(literal.map((p) => p.id))
  expect(ranked.map((p) => p.material.label)).toEqual([
    '框选标注 · 文献 · 第 6 页 · #2',
    '框选标注 · 文献 · 第 6 页 · #3',
  ])
  expect(literal[0].hit.source).toEqual(box)
  for (const item of [...literal, ...ranked]) {
    expect(item.material.source).toMatchObject({ paperId: a.id, page: 6, quote: '' })
    expect(insertItem(item)).toMatchObject({ figure: false, text: area.note, source: item.hit.source })
    expect(resolvePassages(project)(item)?.id).toBe(item.id)
  }
})

test('限定单篇时可在全文索引尚未完成前检索该文献的所有标注，不带入其他文献或项目字段', () => {
  const { project, a, b } = sample()
  const rows = vectorCorpus(project, 'all', [{ id: b.id, title: b.title, pages: ['不应命中的正文'] }], a.id)
  expect(rows).toHaveLength(4)
  expect(rows.every((row) => row.hit.tab === paperTab(a.id))).toBe(true)
  expect(lexical('校正', rows).words).toHaveLength(2)
  expect(JSON.stringify(rows)).not.toMatch(/另一篇|不应命中的正文/)
  const scanned = vectorCorpus(project, 'papers', [{ id: a.id, title: a.title, pages: ['真实文本层'] }], a.id)
  expect(scanned.map((row) => row.material.text)).toContain('真实文本层')
  expect(vectorCorpus(project, 'notes', [], a.id)).toEqual([])
  expect(projectPassages(project, 'write').every((p) => !p.hit.annotationId)).toBe(true)
})

test('单篇提取和旧授权复核不读取其他文献的标注、文稿、笔记和实验', () => {
  const { project, a, b } = sample()
  function forbid(target: object, field: string) {
    Object.defineProperty(target, field, {
      get() {
        throw Error('不应读取 ' + field)
      },
    })
  }
  for (const field of ['drafts', 'notes', 'runs', 'plans', 'submissions']) forbid(project, field)
  forbid(b, 'annotations')
  const [first] = literalPassages(project, findAnnotations(a, '原句'), '原句')
  const ranked = vectorCorpus(project, 'papers', [], a.id)
  const resolve = resolvePassages(project)
  for (const item of [first.item!, ...ranked]) expect(resolve(item)?.id).toBe(item.id)
})

test('同一标注相同文字只保留原句，空标注、错误来源及重复标识都不生成授权资料', () => {
  const { project, a, source, mark } = sample()
  mark.note = '  ' + source.quote + '  '
  a.annotations!.push(
    { id: 'empty', note: '', source: { ...source, quote: '' } },
    { id: 'wrong', note: '原句', source: { ...source, paperId: 'b' } },
    { id: 'bad', note: '原句', source: { ...source, page: 0 } },
    { id: 'duplicate', note: '原句', source },
    { id: 'duplicate', note: '原句', source },
  )
  const [only] = findAnnotations(a, '原句')
  expect(only.annotationField).toBe('quote')
  expect(findAnnotations(a, '原句')).toHaveLength(1)
  expect(vectorCorpus(project, 'all', [], a.id).filter((r) => r.material.text.includes('原句'))).toHaveLength(
    1,
  )
  const rows = allProjects([project], '原句')
  expect(rows).toHaveLength(2)
  expect(rows.every((r) => r.hit.annotationField === 'quote')).toBe(true)
})

test('标注移动、改写或删除后旧材料不可再次使用，同名其他文献不接管旧结果', () => {
  const { project, a, mark, area, matches, select } = sample()
  const [literal] = matches('框选校正')
  const ranked = projectPassages(project, 'papers').find((row) => row.hit.annotationId === area.id)!
  const [note] = matches('私人批注')
  const [quote] = matches('原句')
  saveSearch(project.id, {
    q: '校正',
    scope: 'papers',
    selected: a.id,
    advanced: true,
    include: true,
    paused: false,
    top: 0,
    picked: [literal, note, quote],
    ranked: [{ ...ranked, match: '关键词' }],
    visited: literal,
    expanded: ranked,
  })
  area.source.rect!.x += 0.1
  expect(resolvePassages(project)(literal)).toBeUndefined()
  expect(resolvePassages(project)(ranked)).toBeUndefined()
  expect(materialIssue(project, [select(literal)])).toContain('变化')
  mark.note = '另一批注'
  expect(resolvePassages(project)(note)).toBeUndefined()
  expect(resolvePassages(project)(quote)?.id).toBe(quote.id)
  expect(resumeSearch(project)).toMatchObject({
    lost: 2,
    ranked: [],
    staleCurrent: true,
    expanded: undefined,
  })
  mark.source.quote = '更新原句'
  expect(resolvePassages(project)(quote)).toBeUndefined()
  const [current] = matches('更新原句')
  a.annotations = []
  expect(resolvePassages(project)(current)).toBeUndefined()
  expect(resumeSearch(project)?.picked).toEqual([])
  forgetSearch(project.id)
})

test('长文标题限长且上下文对准命中处，片段只携带所选文字并使用独立标识', () => {
  const { project, a, mark, matches } = sample()
  a.title = '📄'.repeat(400)
  mark.note = '前'.repeat(990) + '定位词🎯' + '后'.repeat(900)
  const [row] = matches('定位词')
  expect(row.hit.title).toContain('定位词🎯')
  expect(row.hit.title.length).toBeLessThan(160)
  expect(row.material.label.length).toBeLessThan(100)
  expect(row.material.text).toBe(mark.note)
  const chunks = vectorCorpus(project, 'papers', [], a.id).filter(
    (p) => p.hit.annotationId === mark.id && p.hit.annotationField === 'note',
  )
  expect(new Set([row.id, ...chunks.map((c) => c.id)]).size).toBe(chunks.length + 1)
  const selected = chunks.find((c) => c.material.text.includes('定位词'))!
  expect(selected.material.text.length).toBeLessThanOrEqual(460)
  expect(resolvePassages(project)(selected)?.id).toBe(selected.id)
  mark.note = mark.note.replace('定位词', '已变更')
  expect(resolvePassages(project)(selected)).toBeUndefined()
})

test('结构化标识不受冒号拼接冲突影响，伪造字段或替换锚点会使旧选择失效', () => {
  const { project, a, b } = sample()
  a.id = 'a:b'
  b.id = 'a'
  a.annotations = [{ id: 'c', note: '同一记录', source: { paperId: a.id, page: 1, quote: '正文' } }]
  b.annotations = [{ id: 'b:c', note: '同一记录', source: { paperId: b.id, page: 1, quote: '正文' } }]
  const [first, second] = projectPassages(project, 'papers').filter((p) => p.hit.annotationField === 'note')
  expect(first.id).not.toBe(second.id)
  const resolve = resolvePassages(project)
  expect(resolve({ ...first, hit: { ...first.hit, annotationField: 'quote' } })).toBeUndefined()
  expect(resolve({ ...first, hit: { ...first.hit, source: second.hit.source } })).toBeUndefined()
})
