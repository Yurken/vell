import { readMaterial } from '../assistant/taskMaterials'
import { it, expect } from 'vitest'
import { createProject, newDraft, newBlock, type Source } from '../../shared/model'
import { compose } from '../assistant/shared'
import { restoreVersion } from '../notes/history'
import { boundId, noteLinks } from '../notes/links'
import { undoChange, applyPassage } from '../writing/passage'
import { cleanMarkdown } from './shared'
import {
  textChoices,
  chooseTarget,
  resolveTarget,
  translationInput,
  updateText,
  copyEvidence,
} from './textTargets'

const source: Source = { paperId: '原文', page: 7, quote: '禁止外发底稿' }
const second: Source = { paperId: '引文二', page: 8, quote: '禁止外发其他资料' }
const web = {
  id: '网页',
  title: '网页标题',
  authors: '作者',
  year: '2025',
  doi: '',
  url: 'https://private.invalid',
  accessed: '2026-01-01',
  quote: '禁止外发摘要',
}

it('整理保留 YAML、行首标签、代码、公式、硬换行和原有换行符，重复执行结果相同', () => {
  const fence = String.fromCharCode(96).repeat(3)
  const fixed = [
    '---',
    'tags: [alpha]   ',
    '---',
    '#统计/样本',
    fence + 'ts',
    '##code\t',
    fence,
    '    ##缩进代码\t',
    '~~~',
    '##code   ',
    '~~~',
    '$$',
    '##formula\t',
    '$$',
    '\\[',
    '##math   ',
    '\\]',
    '保留换行  ',
    '#######测试',
  ].join('\r\n')
  const output = cleanMarkdown(fixed + '\r\n##结果\t\r\n###讨论 \r\n段落    \r\n')
  expect(output).toBe(fixed + '\r\n## 结果\r\n### 讨论\r\n段落  \r\n')
  expect(cleanMarkdown(output)).toBe(output)
})

it('重名笔记和段落分别定位，整理只更改所选笔记，可恢复绑定、原文和正文', () => {
  const p = createProject('项目')
  const original = '##方法\n#统计/样本\n[[对照]]'
  p.notes = [
    { id: 'a', text: original, modified: 1 },
    { id: 'b', text: original, modified: 2, source },
    { id: 'c', text: '# 对照', modified: 3 },
  ]
  p.drafts[0].blocks = [{ id: 'a', text: original }]
  const choices = textChoices(p)
  expect(new Set(choices.map((x) => x.value)).size).toBe(4)
  expect(new Set(choices.map((x) => x.label)).size).toBe(4)
  expect(choices[1].value).toBe('b')
  const selected = chooseTarget(p, choices[1])
  expect(updateText(p, selected, cleanMarkdown(original))).toMatchObject({ tab: 'notes', noteId: 'b' })
  const note = p.notes[1]
  expect(note.text).toBe('## 方法\n#统计/样本\n[[对照]]')
  expect(noteLinks(note).tags.has('统计/样本')).toBe(true)
  expect(boundId(note, '对照')).toBe('c')
  expect(note.source).toEqual(source)
  expect(p.notes[0].text).toBe(original)
  expect(p.drafts[0].blocks[0].text).toBe(original)
  expect(note.versions?.[0]).toMatchObject({ text: original, automatic: true })
  expect(restoreVersion(p, 'b', note.versions![0].id)).toBe(true)
  expect(note.text).toBe(original)
  expect(note.source).toEqual(source)
  expect(boundId(note, '对照')).toBe('c')
})

it('原资料已切换、删除或重新绑定时不覆盖，不增加多余版本', () => {
  const p = createProject('项目')
  p.notes = [{ id: 'note', text: '方法', modified: 1, web }]
  const target = chooseTarget(p, textChoices(p)[0])
  expect(copyEvidence(resolveTarget(p, target)).web).toEqual(web)
  expect(updateText(p, target, '方法')).toBeUndefined()
  expect(updateText(p, target, ' ')).toBeUndefined()
  expect(updateText({ ...p, id: '其他项目' }, target, '更新')).toBeUndefined()
  expect(updateText({ ...p, notes: [] }, target, '更新')).toBeUndefined()
  p.notes[0].wikiTargets = [{ title: '对照', noteId: 'other' }]
  expect(updateText(p, target, '更新')).toBeUndefined()
  expect(translationInput(p, target, target.baseline)).toBeUndefined()
  expect(p.notes[0].text).toBe('方法')
  expect(p.notes[0].versions).toBeUndefined()
})

it('另一篇同名稿件的同 ID 段落能独立更新和撤销，保留实验、笔记、综述与多条引文', () => {
  const p = createProject('项目')
  const first = p.drafts[0]
  const other = newDraft(first.title)
  const block = {
    ...newBlock('##结论'),
    runId: 'run',
    noteId: 'note',
    surveyText: '旧版',
    source,
    extraSources: [second],
  }
  first.blocks = [structuredClone(block)]
  other.blocks = [structuredClone(block)]
  other.lastInsert = { id: 'prev', text: '内容', after: '', batch: [{ id: block.id, text: block.text }] }
  p.drafts.push(other)
  const selected = chooseTarget(p, textChoices(p)[1])
  expect(copyEvidence(resolveTarget(p, selected))).toMatchObject({ source, extraSources: [second] })
  expect(updateText(p, selected, '## 结论')).toMatchObject({
    tab: 'write',
    draftId: other.id,
    passage: { blockId: block.id },
  })
  expect(other.blocks[0]).toEqual({ ...block, text: '## 结论' })
  expect(first.blocks[0]).toEqual(block)
  expect(other.lastInsert).toBeUndefined()
  expect(updateText(p, selected, '不能重复写入')).toBeUndefined()
  undoChange(other, p.messages)
  expect(other.blocks[0]).toEqual(block)
  other.blocks[0].source = second
  expect(updateText(p, selected, '已更换来源')).toBeUndefined()
})

it('翻译只授权选中的文字，手改后不再关联目标和引文，保留全文写回前的核对', () => {
  const p = createProject('项目')
  const draft = p.drafts[0]
  draft.title = '私有稿名'
  const block = { ...newBlock('待处理正文'), source, extraSources: [second] }
  draft.blocks = [block, newBlock('相邻段落')]
  const selected = chooseTarget(p, textChoices(p)[0])
  const request = translationInput(p, selected, block.text)!
  expect(request.isolated).toBe(true)
  expect(request.materials).toHaveLength(1)
  const material = request.materials[0]
  expect(material).toMatchObject({
    source,
    extraSources: [second],
    passage: { draftId: draft.id, blockId: block.id, action: '翻译' },
  })
  const payload = compose(request.prompt, request.materials)
  expect(payload).not.toContain(block.text)
  expect(payload).toContain('read_material')
  expect(
    request.materials
      .map((_, i) => readMaterial(request.materials, { id: 'M' + (i + 1) }).result.text)
      .join('\n'),
  ).toContain(block.text)
  expect(payload).not.toMatch(/相邻段落|私有稿名|禁止外发|baseline|blockId|draftId/)
  const edited = translationInput(p, selected, '手动改写')!
  expect(edited.isolated).toBe(true)
  expect(edited.materials).toEqual([{ label: '待翻译文本', text: '手动改写' }])
  expect(translationInput(p, undefined, '手动改写')).toEqual(edited)
  expect(translationInput(p, selected, ' ')).toBeUndefined()
  expect(p.messages).toEqual([])
  p.messages = [{ id: 'm', answer: '译文', question: request.prompt, passage: material.passage }]
  expect(block.text).toBe('待处理正文')
  const approval = { messageId: 'm', mode: 'replace' as const, text: '译文' }
  applyPassage(p, approval)
  expect(block.text).toBe('译文')
  undoChange(draft, p.messages)
  draft.blocks[0].text = '其他修改'
  expect(applyPassage(p, approval)).toBeUndefined()
  expect(draft.blocks[0].text).toBe('其他修改')
})

it('笔记翻译只带本地出处，无权修改原笔记', () => {
  const p = createProject('项目')
  p.notes = [{ id: 'a', text: '学术内容', modified: 1, web }]
  const target = chooseTarget(p, textChoices(p)[0])
  const request = translationInput(p, target, target.baseline)!
  expect(request.materials[0].passage).toBeUndefined()
  expect(request.materials[0].web).toEqual(web)
  expect(compose(request.prompt, request.materials)).not.toMatch(/private|网页标题|禁止外发/)
  expect(translationInput(p, target, '新文字')!.materials[0].web).toBeUndefined()
})
