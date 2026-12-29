import { expect, it, vi } from 'vitest'
import { currentProject, emptyWorkspace, mindLayouts, mindStyleIds, type MindMap } from '../../shared/model'
import { parseWorkspace } from '../workspace/parse'
import { defaultPresentation } from '../mindmap/presentation'
import { pack, unpack } from './archive'
import { summary } from './backupSummary'
import { copies, decodeManifest, manifest } from './shared'

const root = { id: 'root', topic: '研究问题' }
const branch = { id: 'a', parentId: root.id, topic: '' }
const map: MindMap = {
  id: 'test-map_1',
  updated: 42,
  nodes: [
    root,
    {
      id: 'b',
      parentId: branch.id,
      topic: '结论',
      source: { paperId: 'a'.repeat(64), page: 2, quote: '原文' },
      noteId: 'xy-note-a%20b',
    },
    { ...branch, direction: 0, expanded: false },
  ],
}

it('旧项目无需创建导图，新增后本机与备份副本保留分支、定位和来源', async () => {
  const w = parseWorkspace(JSON.stringify(emptyWorkspace()))
  expect(decodeManifest(manifest(w)).projects[0]).not.toHaveProperty('mindMaps')
  const p = currentProject(w)
  p.view = 'mindmap'
  p.tabs.push(p.view)
  p.mindMaps = [map]
  p.mindMapId = map.id
  p.mindNodeId = branch.id
  p.history = { back: [{ tab: p.view, mindMapId: 'deleted', mindNodeId: 'gone' }], forward: [] }
  expect(currentProject(parseWorkspace(JSON.stringify(w)))).toEqual(p)
  const read = vi.fn()
  const { archive } = await unpack(await pack(manifest(w), read))
  expect(read).not.toHaveBeenCalled()
  expect(archive).toMatchObject({ version: 1, files: [] })
  const copy = copies(w, archive).projects[0]
  expect(copy.id).not.toBe(p.id)
  expect(copy).toMatchObject({
    mindMaps: [map],
    mindMapId: map.id,
    mindNodeId: branch.id,
    view: 'mindmap',
    history: p.history,
  })
  expect(summary(copy, false)).toContain('1 张思维导图')
  p.history.back[0].mindNodeId = 'invalid id'
  expect(() => manifest(w)).toThrow('校验失败')
})

it('旧导图不补写默认值，每张图的风格和布局在本机与备份中独立保留，包括新版名称', async () => {
  const w = emptyWorkspace()
  const variants: MindMap[] = mindStyleIds.map((style, i) => ({
    ...map,
    id: 'map-' + i,
    style,
    layout: mindLayouts[i % mindLayouts.length],
  }))
  const mindMaps = [map, ...variants, { ...map, id: 'future', style: '新风格', layout: 'radial' }]
  const projects = [{ ...currentProject(w), mindMaps }]
  const local = parseWorkspace(JSON.stringify({ ...w, projects }))
  expect(currentProject(local).mindMaps).toStrictEqual(mindMaps)
  const { archive } = await unpack(await pack(manifest(local), vi.fn()))
  expect(copies(w, archive).projects[0].mindMaps).toStrictEqual(mindMaps)
})

it('项目配色、节点样式与内容、关系和演示设置可随备份恢复', async () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const canvas = { compact: true, palette: ['#566677', '#8899aA'], showNotes: true }
  p.mindThemes = [{ name: '研究', style: 'pastel', layout: 'side', canvas }]
  p.mindMaps = [
    {
      ...map,
      canvas,
      presentation: { ...defaultPresentation, theme: 'sky', layout: 'tree' },
      nodes: [
        root,
        {
          ...branch,
          format: { shape: 'pill', fontWeight: 700, align: 'center' },
          branch: { position: { x: -50, y: 120 }, region: true, ties: [{ target: 'b', label: '补充' }] },
          content: {
            tags: ['待核实'],
            equation: 'h_t',
            task: { done: true },
            attachment: { name: 'notes.md', text: '原文' },
          },
        },
        map.nodes[1],
      ],
    },
  ]
  const local = parseWorkspace(JSON.stringify(w))
  const { archive } = await unpack(await pack(manifest(local), vi.fn()))
  const copy = copies(w, archive).projects[0]
  expect(copy.mindMaps).toStrictEqual(p.mindMaps)
  expect(copy.mindThemes).toStrictEqual(p.mindThemes)
})

it('拒绝重复标识、额外根、孤立节点、闭环和无效渲染字段', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const archive = decodeManifest(manifest(w))
  for (const fields of [
    { mindMaps: {} },
    { mindMapId: 'unsafe space' },
    { mindNodeId: 7 },
    { mindMaps: [map, map] },
    { mindMaps: [{ ...map, id: '' }] },
    { mindMaps: [{ ...map, updated: 'now' }] },
    { mindMaps: [{ ...map, style: { color: 'red' } }] },
    { mindMaps: [{ ...map, style: null }] },
    { mindMaps: [{ ...map, layout: 1 }] },
    { mindMaps: [{ ...map, layout: false }] },
    { mindThemes: [{ name: '空配色', style: 'vell', layout: 'side', canvas: { palette: [] } }] },
    { mindMaps: [{ ...map, canvas: { background: 'url(https://invalid.example)' } }] },
    { mindMaps: [{ ...map, presentation: { ...defaultPresentation, theme: 'constructor' } }] },
    ...[
      [],
      [null],
      [branch, root],
      [root, { ...branch, parentId: undefined }],
      [root, branch, branch],
      [root, { ...branch, parentId: 'absent' }],
      [root, { ...branch, parentId: 'a' }],
      [root, { ...branch, parentId: 'b' }, map.nodes[1]],
      [root, { ...branch, id: '"]' }],
      [root, { ...branch, topic: 2 }],
      [root, { ...branch, expanded: 1 }],
      [root, { ...branch, direction: 2 }],
      [root, { ...branch, format: { fontSize: 900 } }],
      [root, { ...branch, branch: { position: { x: 90000, y: 0 } } }],
      [root, { ...branch, content: { picture: 'https://example.org/a.png' } }],
      [root, { ...branch, content: { url: 'javascript:alert(0)' } }],
      [root, { ...branch, noteId: {} }],
      [root, { ...branch, source: { ...map.nodes[1].source, page: 0 } }],
    ].map((nodes) => ({ mindMaps: [{ ...map, nodes }] })),
  ]) {
    const projects = [{ ...p, ...fields }]
    expect(() => parseWorkspace(JSON.stringify({ ...w, projects }))).toThrow('项目数据不完整')
    expect(() => decodeManifest(JSON.stringify({ ...archive, projects }))).toThrow('校验失败')
  }
})

it('深层导图校验无需递归', () => {
  const w = emptyWorkspace()
  const nodes: MindMap['nodes'] = [root]
  for (let i = 1; i <= 12000; i++) {
    nodes.push({ id: String(i), parentId: nodes[i - 1].id, topic: '' })
  }
  currentProject(w).mindMaps = [{ ...map, nodes }]
  expect(currentProject(parseWorkspace(JSON.stringify(w))).mindMaps?.[0].nodes).toHaveLength(nodes.length)
})
