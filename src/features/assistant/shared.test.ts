import { describe, expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import { compose, historyFor, projectMaterials, renderTemplate, validTemplate, variables } from './shared'

describe('助手授权范围', () => {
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
