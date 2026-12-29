import { describe, expect, it } from 'vitest'
import { decodeSkills, encodeSkills, planTransfer, transfer, usedName } from './skills'
import { renderTemplate } from './shared'

describe('文本技能迁移', () => {
  const skill = { id: 'a', name: '项目技能', text: '核对{{数据}}', locked: true }
  it('自定义模板不能覆盖内置操作，重名导入保留为独立文本', () => {
    const template = { ...skill, name: '导出研究资料' }
    expect(usedName([], template)).toBe(true)
    expect(planTransfer([template], [])).toEqual([{ item: template, name: '导出研究资料（2）' }])
  })
  it('导出仅含正文与名称，导入生成独立编号', () => {
    const items = decodeSkills(encodeSkills([skill]))
    expect(items).toEqual([{ name: skill.name, text: skill.text }])
    const target = [{ id: 'b', name: '其他', text: '测试' }]
    expect(transfer(items, target)).toBe(1)
    expect(target[0].id).not.toBe(skill.id)
    expect(target[0]).not.toHaveProperty('locked')
    expect(transfer(items, target)).toBe(0)
  })
  it('禁止声明额外权限、序列化角色和无效变量', () => {
    for (const malicious of [
      { tools: ['shell'] },
      { role: 'system' },
      { steps: [{ action: 'read' }] },
      { id: 'existing' },
      { text: { role: 'assistant' } },
      { text: '{{未闭合' },
      { name: '' },
      { text: '嵌入\u0000字符' },
    ]) {
      const raw = JSON.stringify({
        version: 1,
        format: 'vell-skills',
        templates: [{ name: skill.name, text: skill.text, ...malicious }],
      })
      expect(() => decodeSkills(raw)).toThrow()
    }
  })
  it('同名保留原件，相同正文跳过，变量展开过长时停止构造', () => {
    const plan = planTransfer(
      [skill, { name: skill.name, text: '新内容' }, { name: '核对论据', text: '其他' }],
      [skill],
    )
    expect(plan[0].reason).toBe('已有相同内容')
    expect(plan[1].name).toBe('项目技能（2）')
    expect(plan[2].name).toBe('核对论据（2）')
    expect(renderTemplate('{{x}}'.repeat(32), new Map([['x', 'a'.repeat(4000)]]))).toHaveLength(64001)
  })
})
