import { describe, expect, it } from 'vitest'
import { currentProject, emptyWorkspace } from '../../shared/model'
import { decodeSkills, encodeSkills, planTransfer, skillList, transfer, usedName, validSkill } from './skills'
import { renderTemplate, variables } from './shared'
import { maxWikiScope, memoryWiki, memoryWikiPrompt } from './memoryWiki'

describe('整理项目记忆', () => {
  it('内置技能按用户指定的范围生成与外部调用一致的任务说明', () => {
    const workspace = emptyWorkspace()
    const wiki = skillList(currentProject(workspace), workspace).filter(
      ({ template }) => template.name === '整理项目记忆',
    )
    expect(wiki).toEqual([{ scope: '内置', template: memoryWiki }])
    expect(validSkill(memoryWiki)).toBe(true)
    expect(variables(memoryWiki.text)).toEqual(['整理范围'])
    const scope = 'R28 的训练参数与实测指标'
    const prompt = renderTemplate(memoryWiki.text, new Map([['整理范围', ' ' + scope + ' ']]))
    expect(prompt).toBe(memoryWikiPrompt(scope))
    expect(prompt).toContain(scope)
    expect(prompt).toMatch(/先查已有记忆[\s\S]+逐条确认保存/)
    expect(prompt).toContain('关联所有出处的原文选段')
    expect(prompt).toContain('修订时保留原设置')
    expect(prompt).not.toMatch(/vell_|sourceQuote|expectedUpdated/)
    expect(prompt).toContain('拒绝或取消后立即停止')
  })

  it('整理范围不能为空或超过上限，不递归解释用户输入的模板符号', () => {
    expect(() => memoryWikiPrompt('   ')).toThrow('整理范围')
    expect(() => memoryWikiPrompt('甲'.repeat(maxWikiScope + 1))).toThrow('整理范围')
    const scope = '{{研究主题}}'.padEnd(maxWikiScope, 'A')
    expect(renderTemplate(memoryWiki.text, new Map([['整理范围', scope]]))).toBe(memoryWikiPrompt(scope))
  })
})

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
