import { describe, expect, it } from 'vitest'
import { createProject, currentDraft, newBlock, paperTab, type Project } from '../../shared/model'
import { createPlot } from '../plots/model'
import { createPaper, currentLocation, find, navigate, newNote, travel } from '../workspace/shared'
import { pageTitle } from '../workspace/usePageNavigation'
import { resultKey } from './continuation'
import { resultLimit, workspaceSearch } from './workspaceSearch'

function search(projects: Project[], query: string) {
  const iterator = workspaceSearch(projects, query)
  let result = iterator.next()
  while (!result.done) result = iterator.next()
  return result.value
}

describe('跨项目本地检索', () => {
  it('只检索绘图的图名，同名图可单独定位并恢复历史位置，忽略删除的图', () => {
    const p = createProject('项目')
    const a = createPlot('光谱响应', '波长,私密数值\n420,80', '私密来源')
    const b = { ...a, id: 'another' }
    p.plots = [a, b]
    expect(find(p, '私密')).toEqual([])
    expect(search([p], '私密').items).toEqual([])
    const hits = find(p, '光谱')
    expect(hits.map((hit) => hit.plotId)).toEqual([a.id, b.id])
    expect(resultKey({ hit: hits[0] })).not.toBe(resultKey({ hit: hits[1] }))
    const matches = search([p], '光谱').items
    expect(matches.map(({ hit }) => hit.plotId)).toEqual([a.id, b.id])
    expect(matches[0].key).not.toBe(matches[1].key)
    navigate(p, matches[0].hit)
    expect(currentLocation(p)).toMatchObject({ tab: 'plots', plotId: a.id })
    p.history = { back: [currentLocation(p)], forward: [] }
    navigate(p, hits[1])
    b.name = '第二组'
    expect(pageTitle(p, 'plots')).toBe('第二组')
    travel(p, 'back')
    expect(p.plotId).toBe(a.id)
    p.plots = [a]
    expect(travel(p, 'forward')).toBeUndefined()
    expect(p.plotId).toBe(a.id)
  })

  it('按笔记标题、正文和摘录定位同一条记录，保留无标题笔记的命中片段', () => {
    const p = createProject('项目')
    const note = { ...newNote('正文用语', { paperId: 'f', page: 2, quote: '摘录原句' }), title: 'Baseline' }
    p.notes = [note, newNote('旧笔记的正文')]
    for (const query of ['baseline', '正文用语', '摘录原句']) {
      expect(search([p], query).items).toMatchObject([{ hit: { noteId: note.id, title: note.title } }])
    }
    expect(search([p], '旧笔记').items[0].hit.title).toBe('旧笔记的正文')
  })

  it('空查询仅列项目，标题和笔记相同的两个项目仍能各自定位', () => {
    const a = createProject('平行课题')
    const b = createProject('平行课题')
    const shared = newNote('同一份检索资料')
    a.notes = [shared]
    b.notes = [structuredClone(shared)]
    const names = search([a, b], '  ')
    expect(names.items.map((r) => r.hit.category)).toEqual(['项目', '项目'])
    const matches = search([a, b], '检索资料').items
    expect(matches.map((r) => r.projectId)).toEqual([a.id, b.id])
    expect(matches[0].key).not.toBe(matches[1].key)
    expect(matches.every((r) => r.hit.noteId === shared.id)).toBe(true)
  })
  it('检索文献元数据及批注，跳到原文；不读取对话、实验日志或任何模型记录', () => {
    const p = createProject('测试')
    const paper = createPaper('x', '量子实验.pdf', 44)
    paper.authors = 'Aria Allen'
    const anchor = { paperId: paper.id, page: 2, quote: '原句' }
    paper.annotations = [{ id: 'a', source: anchor, note: '波长测量' }]
    p.papers = [paper]
    const run = {
      name: '重建',
      id: 'run',
      log: '敏感字段',
      config: '敏感字段',
      result: '偏差降低',
      created: 42,
    }
    p.runs = [run]
    function forbid(obj: object, field: string) {
      Object.defineProperty(obj, field, {
        get() {
          throw Error('不应读取 ' + field)
        },
      })
    }
    for (const field of ['messages', 'assistantDraft', 'assistantMemories', 'codeSnapshots', 'removedPapers'])
      forbid(p, field)
    for (const field of ['log', 'config', 'failure', 'repository', 'environment', 'attachments'])
      forbid(run, field)
    forbid(paper, 'studies')
    expect(search([p], '敏感字段').items).toHaveLength(0)
    expect(search([p], 'aria').items[0].hit).toMatchObject({ tab: paperTab(paper.id), title: '量子实验' })
    expect(search([p], '波长').items[0].hit).toMatchObject({ source: anchor })
    expect(search([p], '偏差').items[0].hit).toMatchObject({ runId: 'run', tab: 'experiments' })
  })
  it('文稿按字面量匹配，包括正则字符、表情和 Unicode 大小写差异；定位选区使用原文偏移', () => {
    const p = createProject('项目')
    const d = currentDraft(p)
    const text = 'İ😀 开展 A+B[1] 研究'
    const block = newBlock(text)
    d.blocks.push(block)
    const { hit } = search([p], ' a+b[1] ').items[0]
    expect(hit.draftId).toBe(d.id)
    expect(hit.passage).toEqual({ blockId: block.id, offset: text.indexOf('A+B'), length: 6 })
    expect(search([p], '.*').items).toHaveLength(0)
    expect(search([p], '😀').items[0].hit.passage?.length).toBe(2)
    expect(search([p], '😀').items[0].key).toBe(search([p], 'a+b').items[0].key)
  })
  it('只检索最新计划、当前投稿和意见，不意外命中历史和冻结稿', () => {
    const p = createProject('项目')
    p.plans = [
      {
        id: 'p',
        kind: '假设',
        done: false,
        date: '',
        versions: [
          { text: '计划中的信号', created: 10, sources: [] },
          { text: '过期内容', created: 1, sources: [] },
        ],
      },
    ]
    p.submissions = [
      {
        id: 'sub',
        venue: '期刊甲',
        deadline: '',
        status: '返修',
        draftId: p.draftId,
        materials: { abstract: '摘要的信号', letter: '', review: '' },
        sentMaterials: { abstract: '过期内容', letter: '', review: '' },
        comments: [{ id: 'c', text: '意见', reply: '回复中的信号', resolved: false }],
      },
    ]
    expect(search([p], '过期内容').items).toHaveLength(0)
    expect(search([p], '信号').items.map((r) => r.hit)).toMatchObject([
      { tab: 'home', planId: 'p' },
      { tab: 'submission', review: { submissionId: 'sub' }, submissionField: 'abstract' },
      { tab: 'submission', review: { submissionId: 'sub', commentId: 'c' } },
    ])
  })
  it('跨项目轮流检索并限制结果和字段大小，大项目不会占满所有命中', () => {
    const a = createProject('甲'),
      b = createProject('乙')
    a.notes = Array.from({ length: resultLimit * 3 }, (_, i) => newNote('相同词' + i))
    b.notes = [newNote('相同词')]
    const matches = search([a, b], '相同词')
    expect(matches.items.length).toBe(resultLimit)
    expect(matches.items.some((r) => r.projectId === b.id)).toBe(true)
    expect(matches.limited).toBe(true)
    a.notes = [newNote('a'.repeat(70000) + '末尾')]
    expect(search([a], '末尾')).toEqual({ items: [], limited: true })
  })
  it('大库可以在读完前取消；扫描量达到上限时停止读取后续记录', () => {
    const p = createProject('项目')
    p.notes = Array(31000).fill(newNote('无关'))
    Object.defineProperty(p.notes, 30500, {
      get() {
        throw Error('超出扫描范围')
      },
    })
    const scan = workspaceSearch([p], '未命中')
    expect(scan.next().done).toBe(false)
    expect(scan.return({ limited: true, items: [] }).done).toBe(true)
    expect(search([p], '未命中')).toEqual({ items: [], limited: true })
  })
})

it('项目与跨项目检索均可按文件名、导言、章节及书目定位，并保留 Unicode 原始偏移', () => {
  const p = createProject('项目')
  const d = currentDraft(p)
  const text = 'İ😀 A+B[1] 实验设置'
  d.tex = { head: '\\documentclass{article}\n\\begin{document}', tail: '\\end{document}' }
  d.texProject = {
    main: 'paper.tex',
    files: [
      { name: 'sections/method.tex', text },
      { name: 'refs.bib', text: '@article{ref,title={研究结果}}' },
    ],
  }
  d.blocks[0].text = 'İ😀 本文'
  for (const q of [
    'paper.tex',
    'documentclass',
    'end{document}',
    'method.tex',
    'a+b[1]',
    'refs.bib',
    '研究结果',
    '本文',
  ]) {
    const local = find(p, q)
    const all = search([p], q).items
    expect(local).toHaveLength(1)
    expect(all).toHaveLength(1)
    expect(local[0].texMatch).toEqual(all[0].hit.texMatch)
    expect(local[0].passage).toEqual(all[0].hit.passage)
  }
  expect(find(p, 'a+b[1]')[0].texMatch).toMatchObject({
    name: 'sections/method.tex',
    offset: text.indexOf('A+B'),
    length: 6,
  })
  expect(find(p, '本文')[0].passage?.offset).toBe(d.blocks[0].text.indexOf('本文'))
  expect(find(p, 'end{document}')[0].texMatch?.tail).toBe(true)
  expect(find(p, 'method.tex')[0].texMatch?.length).toBe(0)
})
