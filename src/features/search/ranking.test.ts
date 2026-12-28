import { describe, it, expect } from 'vitest'
import { createProject, currentDraft } from '../../shared/model'
import { newNote } from '../workspace/shared'
import { lexical, combine, cosine, terms } from './ranking'
import { sections, exactPages, projectPassages, pagePassages, vectorCorpus } from './corpus'
import { locateSource } from '../reader/shared'

describe('检索与段落定位', () => {
  it('保留含换行、连字与代理对的 PDF 原坐标', () => {
    const text = '示例'.repeat(229) + 'A🎯标记\nﬁnding note'
    const p = { id: 'pdf', title: '实验', pages: ['', text] }
    const [hit] = exactPages([p], '标记finding', 5)
    expect(hit.hit.source?.page).toBe(2)
    expect(locateSource(text, hit.hit.source!).span?.start).toBe(text.indexOf('标记'))
    const chunks = sections(text).map((s) => text.slice(s.start, s.end))
    expect(chunks[1].startsWith('🎯')).toBe(true)
    expect(pagePassages(p, 2).every((x) => locateSource(text, x.material.source!).span)).toBe(true)
  })
  it('检索范围不包含会话、记忆、日志、配置或写作便签', () => {
    const p = createProject('主题')
    const secret = 'PRIVATE-SAMPLE'
    p.notes.push(newNote('超参数复核'))
    p.runs.push({ id: '1', name: '实验1', result: '准确率提高', config: secret, created: 1, log: secret })
    p.assistantMemories = [{ id: 'a', text: secret, updated: 0 }]
    p.messages.push({ id: '2', question: secret, answer: secret })
    currentDraft(p).memo = secret
    currentDraft(p).blocks[0].text = '文稿第一段'
    const items = projectPassages(p, 'all')
    expect(items).toHaveLength(3)
    expect(JSON.stringify(items)).not.toContain(secret)
    expect(projectPassages(p, 'notes').map((p) => p.material.text)).toEqual(['超参数复核'])
    expect(projectPassages(p, 'write')[0].hit.passage?.blockId).toBe(currentDraft(p).blocks[0].id)
  })
  it('指定单篇 PDF 时不传其他文献或笔记', () => {
    const p = createProject('单篇')
    p.notes.push(newNote('私人笔记'))
    const items = vectorCorpus(
      p,
      'all',
      [
        { id: 'a', title: '甲', pages: ['允许检索'] },
        { id: 'b', title: '乙', pages: ['其他原件'] },
      ],
      'a',
    )
    expect(items.map((x) => x.material.text)).toEqual(['允许检索'])
  })
  it('中英文关键词与相似语义分别排序，同一文段只出现一次', () => {
    const p = createProject('课题')
    p.notes.push(newNote('方法的准确率'), newNote('精度提升'), newNote('召回率'))
    const items = projectPassages(p, 'notes')
    const words = lexical('准确率', items)
    expect(words.map((r) => r.index)).toEqual([0])
    expect(terms('F1 ablation 学习率')).toEqual(['f1', 'ablation', '学习', '习率'])
    const list = combine(items, words, [
      { index: 1, score: 0.96 },
      { index: 0, score: 0.7 },
      { index: 2, score: -0.1 },
    ])
    expect(list.map((p) => p.match)).toEqual(['混合', '语义'])
    expect(cosine(Float32Array.of(0, 1), Float32Array.of(0, 2))).toBe(1)
    expect(() => cosine(Float32Array.of(1), Float32Array.of(1, 2))).toThrow()
    expect(() => cosine(Float32Array.of(0), Float32Array.of(0))).toThrow()
  })
})
