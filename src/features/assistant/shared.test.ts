import { describe, expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import {
  activeMaterials,
  compose,
  historyFor,
  projectMaterials,
  renderTemplate,
  validTemplate,
  variables,
  sourceScope,
  summarizeUsage,
} from './shared'

describe('助手授权范围', () => {
  it('删除或修改记忆不自动替换已授权文字', () => {
    const p = createProject('项目')
    const items = [
      { id: 'a', memoryId: 'a', label: '项目记忆 · 1', text: '旧版' },
      { id: 'b', memoryId: 'b', label: '项目记忆 · 2', text: '保留' },
    ]
    p.assistantMemories = [
      { id: 'a', text: '新内容', updated: 2 },
      { id: 'b', text: '保留', updated: 1 },
    ]
    expect(activeMaterials(p, items)).toEqual([items[1]])
    p.assistantMemories.shift()
    expect(activeMaterials(p, items)).toEqual([{ ...items[1], label: '项目记忆 · 1' }])
  })
  it('仅发给模型预览中勾选的文本，不携带本地定位或源文件', () => {
    const p = createProject('研究')
    p.notes.push({
      id: 'n',
      text: '样本限制',
      modified: 1,
      source: { paperId: 'private-id', page: 7, quote: 'private-text' },
    })
    p.runs.push({ id: 'r', name: '实验', config: 'seed=1', result: '7', log: 'private-log', created: 1 })
    const materials = projectMaterials(p)
    const prompt = compose('检查', materials.slice(0, 1))
    expect(prompt).toContain('样本限制')
    expect(prompt).not.toMatch(/private|seed/)
    expect(compose('检查', [])).toBe('检查')
  })
  it('只附带当前会话最近六轮完整、已授权的历史', () => {
    const p = createProject('研究')
    const item = { id: 'x', sessionId: p.sessionId, question: '私人内容', answer: '回答' }
    p.messages = Array.from({ length: 8 }, (_, i) => ({ ...item, id: String(i), question: String(i) }))
    p.messages.push(
      { ...item, sessionId: 'previous' },
      { ...item, busy: true },
      { ...item, error: '停止' },
      { ...item, excludeFromHistory: true },
      { ...item, materialLabels: ['旧版附件'] },
      { ...item, source: { paperId: 'private', page: 1, quote: '旧版原文' } },
    )
    expect(
      historyFor(p)
        .filter((m) => m.role === 'user')
        .map((m) => m.content),
    ).toEqual(['2', '3', '4', '5', '6', '7'])
    p.assistantHistory = false
    expect(historyFor(p)).toEqual([])
  })
  it('变量按名称复用，输入值中的占位符只作普通文本', () => {
    const template = '生成{{ 语言 }}标题，使用{{语言}}。'
    expect(variables(template)).toEqual(['语言'])
    expect(validTemplate('{{}}')).toBe(false)
    expect(validTemplate('{{ 未闭合')).toBe(false)
    expect(renderTemplate(template, new Map([['语言', '{{替代}}']]))).toBe('生成{{替代}}标题，使用{{替代}}。')
  })
})

describe('材料出处和接口用量', () => {
  it('单一出处沿用，来源不同、未知和转入历史的轮次不替用户判断引用', () => {
    const source = { paperId: 'a', page: 3, quote: '测试', start: 2, end: 4 }
    const other = { ...source, start: 20, end: 22 }
    expect(sourceScope([source, { ...source }]).source).toEqual(source)
    expect(sourceScope([undefined], source)).toEqual({ source: undefined, materialSources: [source] })
    expect(sourceScope([source, other])).toEqual({ source: undefined, materialSources: [source, other] })
    expect(sourceScope([source, undefined]).source).toBeUndefined()
    expect(sourceScope([]).source).toBeUndefined()
  })
  it('接口报告零值和未报告可区分，缺项不补零', () => {
    const m = { id: 'u', question: 'q', answer: 'a' }
    expect(summarizeUsage([m])).toBeUndefined()
    expect(summarizeUsage([{ ...m, usage: { input: 0, calls: 1 } }])).toEqual({
      input: 0,
      output: undefined,
      partial: true,
    })
    expect(summarizeUsage([{ ...m, usage: { input: 1, output: 0, calls: 1 } }, m])).toEqual({
      input: 1,
      output: 0,
      partial: true,
    })
  })
})
