import { it, expect } from 'vitest'
import { createProject } from '../../shared/model'
import { addManuscript, readText, textManuscript } from './importText'

it('区分标题、章节与围栏代码，不拆开公式或软换行', () => {
  const raw = [
    '# 课题标题',
    '## 摘要',
    '段落一',
    '续行',
    '',
    '段落二',
    '',
    '~~~python',
    '# 不是标题',
    '',
    '# 保留',
    '~~~',
    '### 结果',
    '计算如下',
  ].join('\r\n')
  const data = textManuscript(raw, true)
  expect(data.title).toBe('课题标题')
  expect(data.blocks).toEqual([
    { section: true, text: '摘要' },
    { text: '段落一\n续行' },
    { text: '段落二' },
    { text: '~~~python\n# 不是标题\n\n# 保留\n~~~' },
    { section: true, text: '结果' },
    { text: '计算如下' },
  ])
  const p = createProject('测试')
  const before = structuredClone(p.drafts[0])
  expect(addManuscript(p, data, data.title!)).toBe(true)
  expect(p.drafts).toHaveLength(2)
  expect(p.drafts[0]).toEqual(before)
  expect(p.draftId).toBe(p.drafts[1].id)
})
it('纯文本中 # 不是标题，遇到空文件、二进制或乱码不会覆盖旧稿', () => {
  expect(textManuscript('# 字符', false).blocks[0].text).toBe('# 字符')
  expect(() => readText(new Uint8Array([255, 1]), 'text')).toThrow(/UTF-8/)
  expect(() => readText(new Uint8Array([0]), 'text')).toThrow(/纯文本/)
  const p = createProject('项目')
  expect(addManuscript(p, textManuscript(' ', false), '空稿')).toBe(false)
  expect(p.drafts).toHaveLength(1)
})
