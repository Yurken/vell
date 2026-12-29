import { expect, it } from 'vitest'
import { currentProject, emptyWorkspace, uid, type Run, type Submission } from '../../shared/model'
import { copies, decodeManifest, manifest } from '../backup/shared'
import { replyAddress } from './replyOrigin'
import type { ConditionKey } from './reviewConditions'
import { appendResult } from './shared'
import {
  beginSupplement,
  confirmSupplement,
  previewSupplement,
  returnToReview,
  selectSupplement,
  supplementStatus,
} from './supplement'

function setup() {
  const workspace = emptyWorkspace()
  const p = currentProject(workspace)
  const first: Run = { id: uid(), name: '基线', result: 'F1=0.7', log: '', config: '', created: 0 }
  const second: Run = {
    ...first,
    id: uid(),
    name: '复测',
    result: 'F1=0.79',
    config: '本机参数',
    log: '本机日志',
  }
  p.runs.push(first, second)
  const entry: Submission = {
    id: uid(),
    draftId: p.draftId,
    venue: '评测学报',
    round: 2,
    status: '返修',
    deadline: '',
    comments: [
      { id: uid(), text: '补充原文出处', reply: '', resolved: false },
      {
        id: uid(),
        text: '补充测试集',
        reply: '已列出基线。  ',
        runId: first.id,
        resolved: false,
        blockId: p.drafts[0].blocks[0].id,
      },
    ],
  }
  p.submissions.push(entry)
  const comment = entry.comments[1]
  const address = replyAddress(entry, comment)
  p.review = { submissionId: entry.id, commentId: comment.id, query: '测试集', filter: 'pending' }
  expect(supplementStatus(p)).toBeUndefined()
  expect(beginSupplement(p, address)).toBe('ready')
  const task = p.supplement!
  expect(selectSupplement(p, task.id, second.id)).toBe(true)
  return { p, first, second, entry, comment, address, task, workspace }
}

it('在其他意见停留后仍只追加到原筛选的同轮意见，保留空格和待确认状态', () => {
  const { p, entry, comment, first, second, task } = setup()
  p.review = { submissionId: entry.id, commentId: entry.comments[0].id }
  const before = structuredClone(entry)
  const preview = previewSupplement(p)!
  expect(preview).toMatchObject({ round: 2, number: 2, changed: false, replacing: true, runId: second.id })
  expect(preview.current.result).toBe(first.result)
  expect(JSON.stringify(preview)).not.toContain('本机')
  expect(entry).toEqual(before)
  expect(returnToReview(p, task.id)).toBe(true)
  expect(entry).toEqual(before)
  expect(confirmSupplement(p, preview.key)).toBe(true)
  expect(comment).toMatchObject({
    runId: second.id,
    resolved: false,
    reply: '已列出基线。  \n\n「复测」\nF1=0.79',
  })
  expect(entry.comments[0]).toEqual(before.comments[0])
  expect(p.review).toMatchObject({ commentId: comment.id, filter: 'pending', query: '测试集' })
  expect(confirmSupplement(p, preview.key)).toBe(false)
  expect(p.supplement).toBeUndefined()
})

it('变更前的预览失效，变更后的稿件需再次核对，失效筛选不遮挡目标', () => {
  const { p, comment, first, second } = setup()
  const old = previewSupplement(p)!
  comment.text = '请说明样本量'
  comment.reply = '手动修改的回复'
  first.result = 'F1=0.71'
  expect(confirmSupplement(p, old.key, true)).toBe(false)
  const updated = previewSupplement(p)!
  expect(updated.changed).toBe(true)
  expect(confirmSupplement(p, updated.key)).toBe(false)
  second.result = 'F1=0.8'
  expect(confirmSupplement(p, updated.key, true)).toBe(false)
  const afterEdit = previewSupplement(p)!
  p.drafts[0].blocks[0].text = '修订正文'
  expect(confirmSupplement(p, afterEdit.key, true)).toBe(false)
  expect(confirmSupplement(p, previewSupplement(p)!.key, true)).toBe(true)
  expect(p.review?.query).toBeUndefined()
  expect(comment.reply).toBe('手动修改的回复\n\n「复测」\nF1=0.8')
})

it('发起后仅关联段落变更也需核对，正文不随结果写入回复', () => {
  const { p, comment } = setup()
  p.drafts[0].blocks[0].text = '新段落'
  const preview = previewSupplement(p)!
  expect(preview.changed).toBe(true)
  expect(preview.current.paragraph).toBe('新段落')
  expect(confirmSupplement(p, preview.key)).toBe(false)
  expect(confirmSupplement(p, preview.key, true)).toBe(true)
  expect(comment.reply).not.toContain('新段落')
})

it('切换意见须明确确认，旧预览不能写入新任务或其他项目', () => {
  const { p, entry, address, task, comment } = setup()
  const preview = previewSupplement(p)!
  const other = replyAddress(entry, entry.comments[0])
  expect(beginSupplement(p, address)).toBe('ready')
  expect(previewSupplement(p)?.key).toBe(preview.key)
  expect(beginSupplement(p, other)).toBe('switch')
  expect(beginSupplement(p, other, 'wrong')).toBe('switch')
  expect(p.supplement).toBe(task)
  expect(confirmSupplement({ ...structuredClone(p), id: uid() }, preview.key)).toBe(false)
  expect(beginSupplement(p, other, task.id)).toBe('ready')
  expect(p.supplement?.candidateId).toBeUndefined()
  expect(confirmSupplement(p, preview.key, true)).toBe(false)
  expect(comment.reply).toBe('已列出基线。  ')
})

it('未实测、目标变更、已处理或已移除均不能带回', () => {
  const { p, task, entry, comment, second } = setup()
  const preview = previewSupplement(p)!
  for (const status of ['失败', '计划中'] as const) {
    second.status = status
    expect(selectSupplement(p, task.id, second.id)).toBe(false)
    expect(confirmSupplement(p, preview.key, true)).toBe(false)
  }
  delete second.status
  second.result = 'F1=NaN'
  expect(previewSupplement(p)).toBeUndefined()
  second.result = preview.result
  entry.round = 3
  expect(confirmSupplement(p, preview.key, true)).toBe(false)
  entry.round = 2
  comment.resolved = true
  expect(previewSupplement(p)).toBeUndefined()
  expect(confirmSupplement(p, preview.key, true)).toBe(false)
  entry.comments.pop()
  expect(returnToReview(p, task.id)).toBe(false)
  expect(confirmSupplement(p, preview.key, true)).toBe(false)
})

it('已有同名结果只更换关联，数值前缀不同的实测值仍能追加', () => {
  const { p, comment, second } = setup()
  const text = '「复测」\nF1=0.79'
  expect(appendResult(text + '8', second)).toBe(text + '8\n\n' + text)
  comment.reply = text
  const preview = previewSupplement(p)!
  expect(preview.reply).toBe(text)
  expect(confirmSupplement(p, preview.key, true)).toBe(true)
  expect(comment).toMatchObject({ reply: text, runId: second.id })
})

it('实验条件仅在本次预览生效，只追加勾选项；同名实验序号和未选信息不进入回复', () => {
  const { p, first, second, comment } = setup()
  Object.assign(second, {
    name: first.name,
    sampleCount: 18,
    seed: '73',
    group: '另一组',
    dataVersion: 'data-v4',
    revision: 'c23123',
    environment: '本机环境',
    repository: '本机仓库',
    reported: '0.81',
  })
  const before = structuredClone(p)
  const result = '已列出基线。  \n\n「基线」\nF1=0.79'
  const plain = previewSupplement(p)!
  expect(plain.reply).toBe(result)
  expect(plain.selected).toEqual([])
  expect(JSON.stringify(plain)).not.toContain('本机')
  const selected: ConditionKey[] = ['seed', 'sampleCount']
  const preview = previewSupplement(p, selected)!
  expect(preview.selected).toEqual(['sampleCount', 'seed'])
  expect(preview.reply).toBe(result + '\n\n「基线」\n样本数 18\n随机种子 73')
  expect(confirmSupplement(p, preview.key, false)).toBe(false)
  expect(confirmSupplement(p, plain.key, false, selected)).toBe(false)
  expect(confirmSupplement(p, preview.key, true, ['group'])).toBe(false)
  expect(p).toEqual(before)
  expect(confirmSupplement(p, preview.key, false, selected)).toBe(true)
  expect(comment.reply).toBe(preview.reply)
  expect(comment.runId).toBe(second.id)
  expect(p.messages).toEqual(before.messages)
})

it('已选及候选条件变化均使旧预览失效，重新核对不可绕过当前条件校验', () => {
  const { p, second, comment } = setup()
  second.sampleCount = 15
  second.seed = '21'
  const before = previewSupplement(p, ['seed'])!
  second.sampleCount++
  expect(confirmSupplement(p, before.key, true, before.selected)).toBe(false)
  const next = previewSupplement(p, ['seed'])!
  second.seed = '22'
  expect(confirmSupplement(p, next.key, true, next.selected)).toBe(false)
  const updated = previewSupplement(p, ['seed'])!
  second.seed = ''
  expect(previewSupplement(p, updated.selected)).toBeUndefined()
  expect(confirmSupplement(p, updated.key, true, updated.selected)).toBe(false)
  expect(previewSupplement(p, ['sampleCount', 'sampleCount'])).toBeUndefined()
  expect(previewSupplement(p, ['config' as ConditionKey])).toBeUndefined()
  expect(comment.reply).toBe('已列出基线。  ')
  const approved = previewSupplement(p, ['sampleCount'])!
  expect(confirmSupplement(p, approved.key, false, approved.selected)).toBe(true)
  expect(comment.reply).toBe('已列出基线。  \n\n「复测」\nF1=0.79\n\n「复测」\n样本数 16')
})

it('更换关联时只补缺失的实验条件，不重复写入已有结果和相同条件', () => {
  const { p, second, comment } = setup()
  second.sampleCount = 15
  second.seed = '21'
  comment.reply = '「复测」\nF1=0.79\n\n「复测」\n随机种子 21'
  const preview = previewSupplement(p, ['seed', 'sampleCount'])!
  expect(preview.reply).toBe(comment.reply + '\n样本数 15')
  expect(confirmSupplement(p, preview.key, false, preview.selected)).toBe(false)
  expect(confirmSupplement(p, preview.key, true, preview.selected)).toBe(true)
  expect(comment.reply).toBe(preview.reply)
  expect(comment.runId).toBe(second.id)
})

it('重启或恢复备份后可以继续，原项目预览不能写入副本，错误字段禁止导入', () => {
  const { workspace, p, task } = setup()
  const key = previewSupplement(p)!.key
  const archive = decodeManifest(manifest(workspace))
  const copy = copies(emptyWorkspace(), archive).projects[0]
  expect(copy.supplement).toMatchObject(JSON.parse(JSON.stringify(task)))
  expect(confirmSupplement(copy, key)).toBe(false)
  expect(confirmSupplement(copy, previewSupplement(copy)!.key)).toBe(true)
  expect(p.supplement).toBe(task)
  expect(() =>
    decodeManifest(
      JSON.stringify({ ...archive, projects: [{ ...p, supplement: { ...task, initial: {} } }] }),
    ),
  ).toThrow()
})
