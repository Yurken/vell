import { describe, it, expect } from 'vitest'
import { createProject, currentDraft, newBlock, newDraft, type Project, type Draft } from '../../shared/model'
import { validExtensions } from '../backup/validation'
import { createPaper } from '../workspace/shared'
import { undo } from '../writing/shared'
import { updateCell } from './shared'
import { findings, updateReview, writeSurvey } from './survey'
import { surveyBaseline, type SurveyPlacement } from './surveyDraft'
import { surveyRows, surveySignature, suggestedDraft } from './surveyUsage'
import { clearSurvey, returnSurvey, suspendSurvey, type SurveyForm } from './surveySession'

function verified(id = 'a') {
  const p = createProject('课题')
  const paper = createPaper(id, '论文.pdf', 29)
  p.papers.push(paper)
  for (const field of ['method', 'result'] as const) {
    updateCell(
      paper,
      field,
      field === 'method' ? '方法' : '结果',
      { paperId: paper.id, page: 7, quote: '同一句原文' },
      true,
    )
    updateReview(p, paper.id, field, { selected: true })
  }
  return p
}

function selected(p: Project, d: Draft, keys: string[]): SurveyPlacement {
  return { projectId: p.id, baseline: surveyBaseline(d), keys, approved: new Map() }
}

describe('综述续写', () => {
  it('按文献和列去重，引用同句的其他单元格可继续写入，手改正文不被覆盖', () => {
    const p = verified(),
      d = currentDraft(p)
    const preview = findings(p)
    expect(writeSurvey(p, preview, d.id, '', selected(p, d, ['a:method']))).toBe(true)
    expect(surveyRows(preview, d).map((r) => r.status)).toEqual(['已写入', '新增'])
    d.blocks[0].text = '人工修订'
    const [method, result] = surveyRows(preview, d)
    expect(method.uses[0].changes).toEqual(['文稿已改'])
    expect(method.duplicate).toBe(true)
    expect(result.uses).toHaveLength(0)
    const chosen = selected(p, d, ['a:method', 'a:result'])
    chosen.approved.set(method.key, surveySignature(method))
    expect(writeSurvey(p, preview, d.id, '', chosen)).toBe(false)
    expect(writeSurvey(p, preview, d.id, '')).toBe(true)
    expect(d.blocks.map((b) => b.text)).toEqual(['人工修订', '结果'])
    expect(writeSurvey(p, preview, d.id, '')).toBe(false)
    expect(d.versions[0].blocks[0].text).toBe('人工修订')
  })

  it('核对新旧出处后另写一段，保留原段、来源与版本；再次打开后不重复写入', () => {
    const p = verified(),
      d = currentDraft(p)
    writeSurvey(p, findings(p), d.id, '')
    const before = structuredClone(d.blocks)
    const next = { paperId: 'a', page: 8, quote: '新出处' }
    updateCell(p.papers[0], 'result', '结论补充', next, true)
    updateReview(p, 'a', 'result', { selected: true })
    const preview = findings(p)
    const row = surveyRows(preview, d)[1]
    expect(row.uses[0].changes).toEqual(['对比项已改', '出处已改'])
    const chosen = selected(p, d, [row.key])
    expect(writeSurvey(p, preview, d.id, '', chosen)).toBe(false)
    chosen.approved.set(row.key, surveySignature(row))
    expect(writeSurvey(p, preview, d.id, '', chosen)).toBe(true)
    expect(d.versions[0].blocks).toEqual(before)
    expect(d.blocks.slice(0, 2)).toEqual(before)
    expect(d.blocks[2]).toMatchObject({ text: '结论补充', surveyText: '结论补充', source: next })
    const updated = surveyRows(preview, d)[1]
    expect(updated.uses).toHaveLength(2)
    expect(updated.duplicate).toBe(true)
    expect(updated.status).toBe('已写入')
    expect(writeSurvey(p, preview, d.id, '')).toBe(false)
    undo(d)
    expect(d.blocks).toEqual(before)
    expect(p.papers[0].evidence?.result).toEqual(next)
  })

  it('备份校验兼容没有初始文字的旧稿，同时拒绝非文本基线', () => {
    const p = verified('a'.repeat(64))
    writeSurvey(p, findings(p), p.draftId, '')
    const copy = JSON.parse(JSON.stringify(p))
    expect(validExtensions(copy)).toBe(true)
    delete copy.drafts[0].blocks[0].surveyText
    expect(validExtensions(copy)).toBe(true)
    copy.drafts[0].blocks[0].surveyText = 123
    expect(validExtensions(copy)).toBe(false)
  })

  it('旧版文稿缺少初始文字时仅提示差异，没有确认时不改正文', () => {
    const p = verified(),
      d = currentDraft(p)
    writeSurvey(p, findings(p), d.id, '')
    for (const b of d.blocks) delete b.surveyText
    d.blocks[0].text = '旧稿修改'
    const [method, result] = surveyRows(findings(p), d)
    expect(method.uses[0].changes).toEqual(['稿表有差异'])
    expect(result.status).toBe('已写入')
    expect(writeSurvey(p, findings(p), d.id, '')).toBe(false)
    expect(d.blocks[0].text).toBe('旧稿修改')
  })

  it('优先建议有关联的稿件，跨稿写到节末，另稿和下一章不受影响', () => {
    const p = verified(),
      other = currentDraft(p),
      d = newDraft('综述稿')
    p.drafts.push(d)
    const preview = findings(p)
    expect(suggestedDraft(preview, p.drafts, p.draftId)).toBeUndefined()
    const heading = newBlock('相关工作', true)
    d.blocks = [heading, newBlock('背景'), newBlock('讨论', true), newBlock('已有讨论')]
    const before = structuredClone(d.blocks)
    const chosen = selected(
      p,
      d,
      preview.map((r) => r.paperId + ':' + r.field),
    )
    chosen.section = heading.id
    expect(writeSurvey(p, preview, d.id, '', chosen)).toBe(true)
    expect(d.blocks.map((b) => b.text)).toEqual(['相关工作', '背景', '方法', '结果', '讨论', '已有讨论'])
    expect(d.cursor).toEqual({ blockId: d.blocks[2].id, offset: 0 })
    expect(surveyRows(preview, d)[1].uses[0]).toMatchObject({ index: 3, section: '相关工作' })
    expect(other.blocks[0].text).toBe('')
    expect(currentDraft(p)).toBe(d)
    expect(suggestedDraft(preview, p.drafts, other.id)).toBe(d)
    writeSurvey(p, preview, other.id, '', selected(p, other, ['a:method']))
    expect(suggestedDraft(preview, p.drafts, other.id)).toBe(other)
    undo(d)
    expect(d.blocks).toEqual(before)
  })

  it('新建章节和段落组成一组撤销，恢复空白占位段', () => {
    const p = verified(),
      d = currentDraft(p)
    const old = structuredClone(d.blocks)
    const chosen = selected(p, d, ['a:method', 'a:result'])
    chosen.heading = ' 研究进展 '
    expect(writeSurvey(p, findings(p), d.id, '', chosen)).toBe(true)
    expect(d.blocks[0]).toMatchObject({ section: true, text: '研究进展' })
    expect(d.lastInsert?.batch).toHaveLength(3)
    expect(d.cursor?.blockId).toBe(d.blocks[1].id)
    undo(d)
    expect(d.blocks).toEqual(old)
    delete chosen.baseline
    expect(writeSurvey(p, findings(p), 'new', '新稿', chosen)).toBe(true)
    const created = currentDraft(p)
    expect(created.title).toBe('新稿')
    created.blocks[0].text = '重命名章节'
    undo(created)
    expect(created.blocks).toHaveLength(3)
  })

  it('查阅后再次改动预览或原段，之前的确认失效', () => {
    const p = verified(),
      d = currentDraft(p)
    writeSurvey(p, findings(p), d.id, '')
    updateReview(p, 'a', 'result', { paragraph: '核对过这段' })
    const row = surveyRows(findings(p), d)[1]
    const chosen = selected(p, d, [row.key])
    chosen.approved.set(row.key, surveySignature(row))
    updateReview(p, 'a', 'result', { paragraph: '后续改动' })
    expect(writeSurvey(p, findings(p), d.id, '', chosen)).toBe(false)
    updateReview(p, 'a', 'result', { paragraph: '核对过这段' })
    d.blocks[1].text = '原段另有改动'
    chosen.baseline = surveyBaseline(d)
    expect(writeSurvey(p, findings(p), d.id, '', chosen)).toBe(false)
    expect(d.blocks).toHaveLength(2)
  })

  it('位置失效、跨项目、重复选择、空白标题和过期文稿均原子拒绝', () => {
    const p = verified(),
      d = currentDraft(p)
    const chosen = selected(p, d, ['a:method', 'a:result'])
    const before = structuredClone(p)
    for (const override of [
      { projectId: '其他项目' },
      { section: 'missing' },
      { section: d.blocks[0].id },
      { section: 'section', heading: '新章节' },
      { heading: '   ' },
      { keys: [] },
      { keys: ['a:method', 'a:method'] },
      { keys: ['a:method', 'b:method'] },
    ]) {
      expect(writeSurvey(p, findings(p), d.id, '', { ...chosen, ...override })).toBe(false)
      expect(p).toEqual(before)
    }
    d.blocks[0].text = '预览后修改'
    expect(writeSurvey(p, findings(p), d.id, '', chosen)).toBe(false)
    p.drafts = [newDraft()]
    expect(writeSurvey(p, findings(p), d.id, '', chosen)).toBe(false)
  })

  it('只从同一项目对应文稿后退时恢复预览，取消后不再恢复', () => {
    const p = verified()
    const form: SurveyForm = {
      draftId: p.draftId,
      section: 'related',
      heading: '',
      title: '综述',
      excluded: new Set(['a:method']),
      approved: new Map(),
      filter: '新增',
      query: '原文',
    }
    suspendSurvey({ projectId: p.id, destination: 'write', form, scroll: 125 })
    p.view = 'matrix'
    p.history = { back: [], forward: [{ tab: 'write', draftId: 'another' }] }
    expect(returnSurvey(p)).toBeUndefined()
    p.history.forward[0].draftId = p.draftId
    expect(returnSurvey({ ...p, id: 'other' })).toBeUndefined()
    expect(returnSurvey(p)).toMatchObject({ form, scroll: 125 })
    clearSurvey(p.id)
    expect(returnSurvey(p)).toBeUndefined()
  })
})
