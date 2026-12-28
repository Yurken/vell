import { describe, it, expect } from 'vitest'
import type { StudyRecord } from '../../shared/model'
import { studyMaterials, studyPrompt } from './study'
import { nextStudy, paperStudies, rangeLabel, studySections, studySource, taskLabel } from './studyRecords'

const example: StudyRecord = {
  id: 's',
  paperId: 'p',
  task: '翻译',
  language: '英语',
  start: 7,
  count: 2,
  created: 30,
  text: '【第 7 页】\n七\n\n第二段\n【第 8 页】\n八',
}
describe('保留研读', () => {
  it('每页保留同一个研读目标，未选择原文的页码引用不填充译文或原文', () => {
    const { paperId, task, language, start, count } = example
    const target = { paperId, task, language, start, count }
    const pages = [
      { page: 7, text: '原文甲' },
      { page: 8, text: '原文乙' },
    ]
    const materials = studyMaterials('题名', target, pages)!
    expect(materials[0].study).toBe(materials[1].study)
    expect(materials[0].study).toBe(target)
    expect(materials[1]).toMatchObject({
      label: '题名 · 第 8 页',
      text: '原文乙',
      source: { paperId: 'p', page: 8, quote: '' },
    })
    expect(studyMaterials('题名', target, pages.slice(1))).toBeUndefined()
    expect(studyMaterials('题名', { ...target, count: 0 }, [])).toBeUndefined()
    expect(studyMaterials('题名', target, pages.reverse())).toBeUndefined()
    expect(studyPrompt('翻译', '英语')).toContain('【第 n 页】')
  })
  it('仅有完整有序且页码一致的独立标记时逐页显示，保留段落', () => {
    expect(studySections(example)).toEqual(['七\n\n第二段', '八'])
    expect(studySections({ ...example, text: '【第7页】\r\n七\r\n【第8页】\r\n八' })).toEqual(['七', '八'])
    expect(studySections({ ...example, count: 1, text: '单页结果' })).toEqual(['单页结果'])
    for (const text of [
      '无标记',
      '【第 8 页】\n八\n【第 7 页】\n七',
      '【第 7 页】\n七\n【第 7 页】\n七',
      '【第 7 页】\n七\n【第 9 页】\n九',
      '【第 7 页】\n【第 8 页】\n八',
      '【第 7 页】\n七\n【第 8 页】',
      '【第 7 页】\n七',
      '【第 7 页】\n七\n【第 8 页】\n八\n【第 9 页】\n九',
      '说明\n' + example.text,
      '【第 7 页】\n七 【第 8 页】\n【第 8 页】\n八',
    ])
      expect(studySections({ ...example, text }), text).toBeUndefined()
    expect(studySections({ ...example, task: '复现提纲' })).toBeUndefined()
    expect(studySections({ ...example, count: 1, text: '【第 8 页】\n八' })).toBeUndefined()
  })
  it('整段仅能关联人指定的范围内页面，续读不带旧模型答复或记录标识', () => {
    for (const page of [undefined, 0, 6, 7.5, 9]) expect(studySource(example, page)).toBeUndefined()
    expect(studySource(example, 8)).toEqual({ paperId: 'p', page: 8, quote: '' })
    expect(nextStudy(example, 8)).toBeUndefined()
    expect(nextStudy(example, 9)).toEqual({
      paperId: 'p',
      start: 9,
      count: 1,
      task: '翻译',
      language: '英语',
    })
    expect(nextStudy({ ...example, task: '精读' }, 17)).toEqual({
      paperId: 'p',
      start: 9,
      count: 2,
      task: '精读',
    })
    expect(taskLabel(example)).toBe('翻译 · 英语')
    expect(rangeLabel(example)).toBe('第 7–8 页')
  })
  it('按原件标识、页数和任务过滤，旧文献与原始记录顺序不变', () => {
    const next = { ...example, id: '2', created: 60 }
    const rows = [
      example,
      { ...example, paperId: 'q' },
      { ...example, start: 9 },
      { ...example, start: 0 },
      { ...example, count: 7 },
      { ...example, text: '  ' },
      next,
    ]
    const before = structuredClone(rows)
    expect(paperStudies(undefined, 'p', 9)).toEqual([])
    expect(paperStudies(rows, 'p', 9)).toEqual([next, example])
    expect(paperStudies(rows, 'p')).toEqual([next, example, { ...example, start: 9 }])
    expect(rows).toEqual(before)
  })
})
