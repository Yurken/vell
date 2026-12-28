import { expect, it } from 'vitest'
import { createProject, type Attachment, type Run } from '../../shared/model'
import { removePaper } from '../library/removal'
import { changeAttachment, libraryAction, linkPaper } from './attachmentLinks'
import { retryPlan, saveRecords } from './recordChanges'
import { analysisRequest, comparisonCSV } from './comparisonData'

const image: Attachment = { id: 'image-hash', kind: 'png', size: 257, name: 'private-image.png' }
const pdf: Attachment = { id: 'pdf-hash', kind: 'pdf', size: 512, name: 'private-paper.pdf' }
function fixture() {
  const project = createProject('实验')
  const run: Run = {
    id: 'a',
    name: '基线',
    status: '已记录',
    config: 'seed 42',
    result: 'acc=70%',
    log: '',
    created: 1,
  }
  project.runs = [run, { ...run, id: 'other', attachments: [image] }]
  const target = { projectId: project.id, runId: run.id }
  return { project, run, target }
}

it('按内容去重，允许同名不同文件；更换失败保留原文件', () => {
  const { project, run, target } = fixture()
  expect(changeAttachment(project, target, image)).toBe('')
  expect(changeAttachment(project, target, { ...image, name: '副本.png' })).toContain('相同')
  const another = { ...image, id: 'new-hash' }
  expect(changeAttachment(project, target, another)).toBe('')
  expect(changeAttachment(project, target, another, image)).toContain('相同')
  expect(run.attachments).toEqual([image, another])
  expect(changeAttachment(project, target, pdf, image)).toBe('')
  expect(run.attachments).toEqual([pdf, another])
  expect(changeAttachment(project, target, undefined, image)).toContain('变更')
  expect(run.attachments).toEqual([pdf, another])
})

it('解除只修改本次运行，文稿和其他记录的同一份图片保留；禁止串项目或串运行', () => {
  const { project, run, target } = fixture()
  project.drafts[0].blocks[0].image = image
  expect(changeAttachment(project, { ...target, projectId: 'other' }, image)).toContain('未找到')
  expect(changeAttachment(project, { ...target, runId: 'missing' }, image)).toContain('未找到')
  expect(run.attachments).toBeUndefined()
  changeAttachment(project, target, image)
  expect(changeAttachment(project, target, undefined, image)).toBe('')
  expect(run.attachments).toBeUndefined()
  expect(project.runs[1].attachments).toEqual([image])
  expect(project.drafts[0].blocks[0].image).toEqual(image)
})

it('编辑保留附件，复跑不继承附件，模型材料和对比表不带文件信息', () => {
  const { project, run, target } = fixture()
  changeAttachment(project, target, pdf)
  changeAttachment(project, target, image)
  expect(saveRecords(project, [{ ...run, name: '更新' }], run)).toBe('')
  expect(run.attachments).toEqual([pdf, image])
  expect(retryPlan({ ...run, status: '失败' }).attachments).toBeUndefined()
  const exported = JSON.stringify(analysisRequest(project.runs)) + comparisonCSV(project.runs)
  expect(exported).toContain('acc=70%')
  expect(exported).not.toMatch(/private-|image-hash|pdf-hash|attachments/)
})

it('PDF 仅在明确选择后入库，恢复原题名和阅读位置，不推断实验出处', () => {
  const { project, run, target } = fixture()
  expect(libraryAction(project, image)).toBeUndefined()
  expect(linkPaper(project, target, pdf, '加入文献库')).toBe(false)
  changeAttachment(project, target, pdf)
  expect(linkPaper(project, target, pdf, '加入文献库', 7)).toBe(true)
  expect(project.papers[0]).toMatchObject({ id: pdf.id, page: 7 })
  project.papers[0].title = '核对题名'
  expect(linkPaper(project, target, pdf, '打开文献')).toBe(true)
  expect(project.papers).toHaveLength(1)
  removePaper(project, pdf.id)
  expect(linkPaper(project, target, pdf, '打开文献')).toBe(false)
  expect(linkPaper(project, target, pdf, '恢复到文献库', 1)).toBe(true)
  expect(project.papers[0]).toMatchObject({ title: '核对题名', page: 7 })
  expect(run.source).toBeUndefined()
  changeAttachment(project, target, undefined, pdf)
  expect(linkPaper(project, target, pdf, '打开文献')).toBe(false)
  expect(project.papers).toHaveLength(1)
})
