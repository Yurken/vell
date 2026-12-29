import { expect, test } from 'vitest'
import { createPaper } from '../workspace/shared'
import { libraryPaper, previewOf } from './paperPreview'
import { filterPapers } from './shared'

const line = (str: string, y: number, height = 10, x = 50) => ({
  str,
  transform: [height, 0, 0, height, x, y],
  height,
  width: str.length * height * 0.5,
})

test('分离小型大写字母、脚注与跨行断词，保留真实会议年份和摘要范围', () => {
  const result = previewOf(
    {},
    {},
    [
      line('Published as a conference paper at ICLR 2025', 755),
      line('T', 680, 17),
      line('EMPORAL', 680, 14, 65),
      line(' ', 680, 0, 130),
      line('G', 680, 17, 135),
      line('RAPHS', 680, 14, 150),
      line('Ada Lin', 642, 12),
      line('1', 646, 8, 97),
      line(', Jon Doe', 642, 12, 101),
      line('1 Research Institute', 628),
      line('Abstract', 590, 12),
      line('We propose an interpretable model for link predic-', 562),
      line('tion over time.', 550),
      line('1 Introduction', 528, 12),
      line('Other details.', 508),
    ],
    13,
  )
  expect(result).toEqual({
    title: 'Temporal Graphs',
    authors: 'Ada Lin, Jon Doe',
    year: '2025',
    venue: 'ICLR',
    pages: 13,
    excerpt: 'We propose an interpretable model for link prediction over time.',
  })
})
test('只有文件名时保留缩写，能用新标题、摘要和原文件名检索，不改写已录入字段', () => {
  const original = createPaper('abc', 'Graph_LLM_2024.pdf', 303)
  expect(libraryPaper(original)).toMatchObject({ title: 'Graph LLM', year: '2024' })
  const display = libraryPaper(original, {
    title: 'Learning Graphs',
    authors: 'Jane Lu',
    excerpt: 'knowledge representation',
  })
  expect(filterPapers([display], new Map(), 'Learning jane representation Graph_LLM_2024.pdf')).toEqual([
    display,
  ])
  expect(original).toMatchObject({ title: 'Graph_LLM_2024', authors: '', year: '' })
  const edited = {
    ...original,
    title: '手工题名',
    authors: '王明',
    year: '2023',
    abstract: '原有摘要',
    venue: '已核实期刊',
  }
  expect(
    libraryPaper(edited, {
      title: 'Other',
      authors: 'Other',
      year: '2022',
      excerpt: 'Other',
      venue: 'Other',
    }),
  ).toEqual(edited)
})
test('不将正文、文件时间、引用年份和邮箱当作书目信息', () => {
  const items = [
    line('An introductory paragraph with details.', 710),
    line('Earlier work (Zhao 2019)', 680),
    line('user@example.org', 665),
  ]
  const result = previewOf(
    { Title: 'Microsoft Word - sample.doc', Author: 'user@example.org', CreationDate: 'D:20230401' },
    {},
    items,
    8,
  )
  expect(result).toEqual({ pages: 8 })
})
test('明确的 PDF 元数据优先于文件名，摘要可在标题同一行开始', () => {
  const data = previewOf(
    { Author: 'John Smith', Custom: { Journal: 'JMLR', Year: '2023' } },
    { 'dc:title': 'Model selection' },
    [
      line('摘要：这里是论文的摘要片段，包含实际的研究背景、方法和主要发现。', 621),
      line('关键词：机器学习', 593),
    ],
    4,
  )
  expect(data).toMatchObject({
    title: 'Model selection',
    authors: 'John Smith',
    venue: 'JMLR',
    year: '2023',
    excerpt: '这里是论文的摘要片段，包含实际的研究背景、方法和主要发现。',
  })
})
