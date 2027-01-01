import { afterEach, expect, it } from 'vitest'
import { createProject, currentDraft } from '../../shared/model'
import { forgetSearch, resumeSearch, saveSearch } from './continuation'
import { localTexPassages, vectorCorpus } from './corpus'
import { combine, lexical } from './ranking'
import { resolvePassages } from './resolvePassages'
import { materialForQuestion } from './transfer'
import { texResultLine } from './texSearch'

afterEach(() => forgetSearch())

function fixture() {
  const project = createProject('论文')
  const draft = currentDraft(project)
  draft.blocks = [{ id: 'body', text: '正文只出现一次。' }]
  draft.tex = { head: '  R25 前言', tail: '\nR26 附录' }
  draft.texProject = {
    main: 'paper.tex',
    files: [
      { name: 'parts/results.tex', text: '说明。'.repeat(149) + '🧪R270 旧记录。\nR27 实测 MRR 为 0.801。' },
      { name: 'refs.bib', text: '@article{R28, title={Temporal prediction}}' },
      { name: 'R29.tex', text: '' },
    ],
  }
  const search = (query: string) => {
    const corpus = localTexPassages(project, 'write')
    return combine(corpus, lexical(query, corpus), [])
  }
  return { project, draft, search }
}

it('本机关键词检索主文件头尾、子文件和书目，保留各文件原始偏移，不扩大向量范围', () => {
  const { project, draft, search } = fixture()
  const local = localTexPassages(project, 'write')
  expect(localTexPassages(project, 'all')).toEqual(local)
  expect(localTexPassages(project, 'papers')).toEqual([])
  expect(localTexPassages(project, 'notes')).toEqual([])
  expect(vectorCorpus(project, 'all', []).map((item) => item.material.text)).toEqual(['正文只出现一次。'])
  const [results, bib] = draft.texProject!.files
  for (const [query, name, text, tail] of [
    ['R25', 'paper.tex', draft.tex!.head, false],
    ['R26', 'paper.tex', draft.tex!.tail, true],
    ['R27 MRR', results.name, results.text, false],
    ['R28 prediction', bib.name, bib.text, false],
  ] as const) {
    const rows = search(query)
    expect(rows).toHaveLength(1)
    const [item] = rows
    expect(item.hit).toMatchObject({ tab: 'write', draftId: draft.id, texMatch: { name, tail } })
    const { offset, length } = item.hit.texMatch!
    expect(text.slice(offset, offset + length)).toBe(item.material.text)
  }
  expect(search('R27')[0].hit.texMatch?.offset).toBe(results.text.indexOf('R27 实测'))
  expect(search('R29')[0].hit.texMatch).toMatchObject({ name: 'R29.tex', length: 0 })
})

it('多行源码的命中预览与选区指向同一行，不选中整个片段', () => {
  const { draft, search } = fixture()
  const file = draft.texProject!.files[0]
  const prefix = '说明。'.repeat(150) + '\n🧪 前置内容\r\n'
  const line = 'R27 实测 MRR 为 0.347。'
  file.text = prefix + line + '\n尾注。'
  const [row] = search('r-27 MRR')
  const hit = texResultLine(row.hit, 'r-27 MRR')
  expect(hit.title).toBe(line)
  expect(hit.texMatch).toMatchObject({ offset: prefix.length, length: line.length })
  expect(row.hit.title).toContain('尾注')
})

it('仅允许恢复未变动的源码导航，不把源码片段当作可提交的任务资料', () => {
  const { project, draft, search } = fixture()
  const ranked = search('R27 MRR')
  const [visited] = ranked
  saveSearch(project.id, {
    q: 'R27 MRR',
    scope: 'write',
    include: false,
    selected: '',
    advanced: false,
    paused: false,
    top: 0,
    picked: [],
    current: visited.id,
    visited,
    ranked,
  })
  expect(resumeSearch(project)).toMatchObject({ current: visited.id, ranked, staleCurrent: false })
  const resolve = resolvePassages(project)
  expect(resolve({ ...visited, material: materialForQuestion(project, visited) })).toBeUndefined()
  const moved = structuredClone(visited)
  moved.hit.texMatch!.offset++
  expect(resolve(moved)).toBeUndefined()
  const file = draft.texProject!.files[0]
  const original = file.text
  file.text = original.replace('0.801', '0.925')
  expect(resumeSearch(project)).toMatchObject({ current: undefined, ranked: [], staleCurrent: true })
  file.text = original
  file.name = 'renamed.tex'
  expect(resumeSearch(project)).toMatchObject({ current: undefined, ranked: [], staleCurrent: true })
})
