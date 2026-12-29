import { expect, it } from 'vitest'
import { currentDraft, emptyWorkspace } from '../../shared/model'
import { topicIndex } from '../library/topics'
import { styleOf, colorOf } from '../reader/markup'
import { decodeManifest, manifest } from './shared'
import { convertLegacy, type Legacy } from './legacy'

const file = { pdfId: 'd'.repeat(64), pdfName: '合成.pdf', pdfSize: '128' }
const row = { id: 'p', title: '主记录', venue: '会议', research_interest_id: 'child', ...file }
const box = { x: 0.1, y: 0.2, w: 0.45, h: 0.1 }
const mark = {
  id: 'm',
  paper_id: 'p',
  page: '7',
  content: '批注',
  highlight_positions: JSON.stringify([box]),
}

function report(rows: Legacy['rows']): Legacy {
  return {
    edition: 'com.xiaoyan.desktop',
    token: 'synthetic',
    bytes: 200,
    counts: Object.fromEntries(Object.entries(rows).map(([name, items]) => [name, items.length])),
    rows,
  }
}

it('同一 PDF 的不同书目保留各自归属，重复记录的标注仍可回到原文，完整备份仅存一份 PDF', () => {
  const legacy = report({
    research_interests: [
      { id: 'child', topic: '召回', parent_id: 'root' },
      { id: 'root', topic: '检索' },
      { id: 'other', topic: '对照' },
    ],
    papers: [
      row,
      { ...row, id: 'q', research_interest_id: 'other', title: '期刊版本', venue: '期刊' },
      { id: 'no', title: '仅书目', issue: 'mismatch', venue: '增刊', research_interest_id: 'child' },
    ],
    paper_notes: [{ ...mark, paper_id: 'q', style: 'underline', highlight_color: 'purple' }],
    knowledge_notes: [{ id: 'k', title: '要点', research_interest_id: 'child', content: '正文' }],
  })
  const before = structuredClone(legacy)
  const { project, issues, mapped } = convertLegacy(legacy)
  expect(legacy).toEqual(before)
  expect(mapped).toBe(8)
  expect(project.papers).toHaveLength(1)
  expect(project.papers[0]).toMatchObject({ title: '主记录', venue: '会议', page: 1 })
  expect(project.candidates?.map((c) => c.venue)).toEqual(['期刊', '增刊'])
  const tree = topicIndex(project.topics, [...project.papers, ...project.candidates!])
  expect(tree.byTopic.get('xy-topic-child')?.path).toBe('检索 / 召回')
  expect(tree.byTopic.get('xy-topic-root')?.entries).toEqual(new Set([file.pdfId, 'xy-candidate-no']))
  expect(tree.byTopic.get('xy-topic-other')?.entries).toEqual(new Set([file.pdfId, 'xy-candidate-q']))
  expect(tree.unassigned.size).toBe(0)
  expect(project.notes[0].text).toContain('召回')
  const annotation = project.papers[0].annotations![0]
  expect(annotation.source).toEqual({ rect: box, page: 7, paperId: file.pdfId, quote: '', textRegion: true })
  expect(project.notes[1].source).toEqual(annotation.source)
  expect(styleOf(annotation)).toBe('underline')
  expect(colorOf(annotation)).toBe('purple')
  expect(issues.join(' ')).toMatch(/校验值.*重复 PDF.*最后阅读页/)
  const archive = decodeManifest(manifest({ ...emptyWorkspace(), projects: [project], active: project.id }))
  expect(archive.projects[0]).toEqual(project)
  expect(archive.files).toEqual([{ id: file.pdfId, size: 128 }])
})

it('循环和孤立主题保留文章，正常子主题仍指向自己的上级，不按名称匹配缺失归属', () => {
  const { project, issues } = convertLegacy(
    report({
      research_interests: [
        { id: 'leaf', topic: '子', parent_id: 'first' },
        { id: 'first', topic: '父', parent_id: 'second' },
        { id: 'second', topic: '另一个', parent_id: 'first' },
        { id: 'loop', topic: '', parent_id: 'loop' },
        { id: 'orphan', topic: '孤立', parent_id: 'gone' },
      ],
      papers: [row, { id: 'a', research_interest_id: 'first', title: '父主题候选' }],
    }),
  )
  expect(project.topics?.map((t) => t.parentId)).toEqual([
    'xy-topic-first',
    undefined,
    undefined,
    undefined,
    undefined,
  ])
  expect(project.topics?.[1].entryIds).toEqual(['xy-candidate-a'])
  expect(topicIndex(project.topics, project.papers).unassigned.has(file.pdfId)).toBe(true)
  expect(issues.join(' ')).toMatch(/缺少上级.*3 个主题存在循环.*缺少名称.*所属主题缺失/)
})

it('文字与形状分别还原，无法精确映射的原属性、异常坐标、脱离原文的摘录都有说明', () => {
  const shapes = [
    ['highlight', 'yellow', 'highlight', 'amber'],
    ['underline', 'blue', 'underline', 'blue'],
    ['strike', 'green', 'strike', 'green'],
    ['rect', 'purple', 'rectangle', 'purple'],
    ['ellipse', 'pink', 'ellipse', 'rose'],
    ['rounded', 'purple', 'rectangle', 'purple'],
  ]
  const { project, issues, mapped } = convertLegacy(
    report({
      papers: [row],
      paper_notes: [
        ...shapes.map(([style, highlight_color], i) => ({
          ...mark,
          id: String(i),
          style,
          highlight_color,
          fill_color: i === 5 ? 'blue' : 'none',
        })),
        { ...mark, id: 'bad', highlight_positions: '[{"x":2}]' },
        {
          ...mark,
          id: 'multi',
          style: 'strike',
          highlight_positions: JSON.stringify([box, { ...box, y: 0.4 }]),
        },
      ],
      paper_corpus: [{ id: 'frag', paper_id: 'unknown', page: '3', text: '摘录', tags: '["保留标签"]' }],
    }),
  )
  const annotations = project.papers[0].annotations!
  expect(annotations).toHaveLength(8)
  expect(mapped).toBe(10)
  for (const [i, [, , style, color]] of shapes.entries()) {
    expect(styleOf(annotations[i])).toBe(style)
    expect(colorOf(annotations[i])).toBe(color)
    expect(annotations[i].source.textRegion).toBe(i < 3 ? true : undefined)
  }
  expect(project.notes[4].text).toContain('pink')
  expect(project.notes[5].text).toMatch(/rounded.*blue/)
  expect(project.notes[6].source?.rect).toBeUndefined()
  expect(project.notes[6].text).toContain('[{"x":2}]')
  expect(project.notes[8].source).toBeUndefined()
  expect(project.notes[8].text).toContain('保留标签')
  expect(issues.join(' ')).toMatch(/原坐标文本.*独立笔记.*无法完全还原/)
})

it('仅有页码和原句时保留文字定位，没有原件时保留原样式说明', () => {
  const { project } = convertLegacy(
    report({
      papers: [row],
      paper_notes: [
        {
          ...mark,
          style: 'underline',
          highlight_color: 'green',
          highlight_text: '原句',
          highlight_positions: '[]',
        },
        { ...mark, id: 'detached', paper_id: 'missing', style: 'rect', highlight_color: 'blue' },
      ],
    }),
  )
  const annotation = project.papers[0].annotations![0]
  expect(annotation.source).toEqual({ paperId: file.pdfId, page: 7, quote: '原句' })
  expect(styleOf(annotation)).toBe('underline')
  expect(project.notes[1].source).toBeUndefined()
  expect(project.notes[1].text).toMatch(/样式 rect.*颜色 blue/)
})

it('超长的上级链不导致递归溢出或静默丢掉主题', () => {
  const topics = Array.from({ length: 1000 }, (_, i) => ({
    id: 't' + i,
    topic: '主题' + i,
    parent_id: i ? 't' + (i - 1) : '',
  })).reverse()
  const { project, issues } = convertLegacy(report({ research_interests: topics }))
  const index = topicIndex(project.topics)
  expect(index.rows).toHaveLength(topics.length)
  expect(Math.max(...index.rows.map((r) => r.depth))).toBe(128)
  expect(issues.join('')).toContain('层级超过')
})

it('只计实际导入行数，主题、Wiki、综述与嵌套版本可独立成项目', () => {
  const { project, mapped } = convertLegacy(
    report({
      research_interests: [{ id: 't', topic: '主题' }],
      surveys: [{ id: 's', query: '综述题目', markdown: '# 综述题目\n\n初稿' }],
      wiki_pages: [{ id: 'p', research_interest_id: 't', title: '页面', content: '最新' }],
      wiki_page_revisions: [{ id: 'r', page_id: 'p', title: '页面', content: '上一版' }],
      review_comments: [{ id: 'missing', submission_id: 'absent' }],
    }),
  )
  expect(mapped).toBe(4)
  expect(currentDraft(project).blocks[0].text).toBe('初稿')
  expect(project.notes[0].versions?.[0].text).toContain('上一版')
  expect(convertLegacy(report({ review_comments: [{ id: 'o', submission_id: 'missing' }] })).mapped).toBe(0)
})
it('导入实验附件按记录保留关联，重复摘要只保存一次；不猜测快照的图片', () => {
  const image = {
    id: 'a',
    attachmentName: 'a.png',
    label: '收敛/趋势.jpg',
    attachmentKind: 'png',
    attachmentId: 'a'.repeat(64),
    attachmentSize: '604',
    experiment_id: 'run_a',
  }
  const rows = report({
    experiment_records: [
      { id: 'run_a', title: '基准' },
      { id: 'run_b', title: '消融' },
    ],
    experiment_snapshots: [{ id: 'snap', experiment_id: 'run_a' }],
    experiment_attachments: [
      image,
      { ...image, id: 'b' },
      { ...image, id: 'c', experiment_id: 'run_b' },
      { ...image, id: 'd', attachmentIssue: 'outside' },
      { ...image, id: 'e', experiment_id: 'none' },
    ],
  })
  const { project, issues, mapped, attachments } = convertLegacy(rows)
  expect(project.runs[0].attachments?.[0].name).toBe('收敛-趋势.png')
  expect(project.runs[0].attachments).toHaveLength(1)
  expect(project.runs[1].attachments).toEqual(project.runs[0].attachments)
  expect(project.runs[2].attachments).toBeUndefined()
  expect(mapped).toBe(5)
  expect(issues.join(' ')).toContain('2 份实验附件')
  expect(attachments.filter((a) => a.skipped).map((a) => a.status)).toEqual([
    '与同一实验的附件重复',
    '不在受管目录或为链接',
    '缺少所属实验',
  ])
  const archive = decodeManifest(manifest({ ...emptyWorkspace(), projects: [project], active: project.id }))
  expect(archive.files).toEqual([{ id: image.attachmentId, kind: 'png', size: 604 }])
  expect(archive.version).toBe(2)
})
it('快照按所属实验核对，跨快照共用原件，缺失或错配的附件不落到主实验', () => {
  const image = {
    id: 'a',
    experiment_id: 'run/a',
    snapshot_id: 'run/a',
    label: '曲线',
    attachmentKind: 'png',
    attachmentId: 'd'.repeat(64),
    attachmentSize: '35',
  }
  const legacy = report({
    experiment_records: [
      { id: 'run/a', title: '对照' },
      { id: 'b', title: '消融' },
    ],
    experiment_snapshots: [
      { id: 'run/a', experiment_id: 'run/a', title: '第一轮' },
      { id: 'second', experiment_id: 'run/a', title: '第二轮' },
      { id: 'wrong', experiment_id: 'b', title: '第三轮' },
    ],
    experiment_attachments: [
      image,
      { ...image, id: 'dup', label: '重复' },
      { ...image, id: 'two', snapshot_id: 'second', label: '预测' },
      { ...image, id: 'missing', snapshot_id: 'gone' },
      { ...image, id: 'unrelated', snapshot_id: 'wrong' },
      { ...image, id: 'noparent', experiment_id: 'deleted' },
      { ...image, id: 'base', snapshot_id: '', label: '总览' },
    ],
  })
  const source = structuredClone(legacy)
  const { project, mapped, attachments, issues } = convertLegacy(legacy)
  expect(legacy).toEqual(source)
  expect(mapped).toBe(8)
  expect(attachments.map((a) => a.status)).toEqual([
    '可导入',
    '与同一快照的附件重复',
    '可导入',
    '缺少所属快照',
    '快照与所属实验不符',
    '缺少所属实验',
    '可导入',
  ])
  expect(issues.join(' ')).toContain('3 份实验附件留在旧库')
  expect(attachments[2].experiment).toBe('对照 · 快照 · 第二轮')
  expect(attachments[4].experiment).toBe('对照')
  const archive = decodeManifest(manifest({ ...emptyWorkspace(), projects: [project], active: project.id }))
  expect(archive.files).toEqual([{ id: image.attachmentId, kind: 'png', size: 35 }])
  expect(archive.projects[0].runs.map((run) => [run.id, run.attachments?.map((a) => a.name)])).toEqual([
    ['xy-run-run%2Fa', ['总览.png']],
    ['xy-run-b', undefined],
    ['xy-snapshot-run%2Fa', ['曲线.png']],
    ['xy-snapshot-second', ['预测.png']],
    ['xy-snapshot-wrong', undefined],
  ])
})
it('旧库未授权不推断路径，缺失或格式不明不创建坏链接', () => {
  const rows = report({ experiment_records: [{ id: 'r', title: '实验' }] })
  rows.counts.experiment_attachments = 3
  const skipped = convertLegacy(rows)
  expect(skipped.issues.join(' ')).toContain('3 份实验附件留在旧库')
  expect(skipped.attachments).toHaveLength(0)
  rows.rows.experiment_attachments = [
    { id: 'a', experiment_id: 'r', attachmentIssue: 'large' },
    { id: 'b', experiment_id: 'r', attachmentIssue: 'limit' },
    { id: 'c', experiment_id: 'r', attachmentId: 'bad' },
  ]
  const checked = convertLegacy(rows)
  expect(checked.attachments.map((a) => a.status)).toEqual([
    '文件超过上限',
    '超出本次导入上限',
    '附件信息不完整',
  ])
  expect(checked.mapped).toBe(1)
  expect(checked.project.runs[0].attachments).toBeUndefined()
})
