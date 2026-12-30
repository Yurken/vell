import { readMaterial } from '../assistant/taskMaterials'
import { expect, it } from 'vitest'
import { currentProject, emptyWorkspace, type Message, type Submission } from '../../shared/model'
import { compose, historyFor } from '../assistant/shared'
import { copies, decodeManifest, manifest } from '../backup/shared'
import { advance, replyRequest } from './revisions'
import { saveSubmittedCopy } from './shared'
import { reviewCopy, replyKey, saveReplyTarget } from './replyOrigin'
import { appendReply, eligibleReply, locateReply, replyHit, replyPreview } from './replyTarget'

async function setup() {
  const workspace = emptyWorkspace()
  const p = currentProject(workspace)
  const draft = p.drafts[0]
  const block = draft.blocks[0]
  block.text = '送审原句'
  const entry: Submission = {
    id: 'submission-one',
    draftId: draft.id,
    venue: '同刊',
    status: '返修',
    round: 1,
    deadline: '',
    comments: [
      {
        id: 'comment-one',
        text: '补充结果',
        reply: '我的回复',
        resolved: false,
        blockId: block.id,
        runId: 'r',
      },
      { id: 'comment-two', text: '补充结果', reply: '另一条意见', resolved: false },
    ],
  }
  p.submissions.push(entry)
  const run = {
    id: 'r',
    name: '复核',
    result: '样本共 24 份',
    log: '隐私日志',
    config: '内部配置',
    created: 1,
  }
  p.runs.push(run)
  saveSubmittedCopy(entry, draft, p)
  block.text = '已补充结果。'
  const [comment, other] = entry.comments
  const { prompt, materials } = replyRequest(p, entry, comment)
  const origin = materials[0].replyOrigin!
  const target = await saveReplyTarget(origin)
  const message: Message = {
    id: 'reply',
    question: prompt,
    sessionId: p.sessionId,
    answer: '已补写',
    replyTarget: target,
  }
  p.messages.push(message)
  const preview = replyPreview(p, entry, comment, message)
  return { p, workspace, entry, comment, other, target, block, run, message, prompt, materials, preview }
}

it('回复绑定只在本地保存，按勾选范围发送，不追加到后续对话上下文，备份和恢复保留匹配', async () => {
  const { workspace, p, entry, comment, target, prompt, materials, preview } = await setup()
  expect(target.baseline).toMatch(/^[a-f0-9]{64}$/)
  expect(await replyKey(preview.state)).toBe(target.baseline)
  const sent = compose(prompt, materials.slice(0, 1))
  expect(sent).not.toContain('补充结果')
  expect(sent).toContain('read_material')
  expect(
    materials
      .slice(0, 1)
      .map((_, i) => readMaterial(materials.slice(0, 1), { id: 'M' + (i + 1) }).result.text)
      .join('\n'),
  ).toContain('补充结果')
  expect(sent).not.toMatch(
    /隐私日志|内部配置|送审原句|我的回复|已补充结果|24|comment-one|submission-one|baseline/,
  )
  expect(JSON.stringify(p.messages)).not.toMatch(/我的回复|送审原句|隐私日志|内部配置|24 份/)
  expect(historyFor(p)).toEqual([])
  const restored = copies(workspace, decodeManifest(manifest(workspace))).projects[0]
  expect(restored.id).not.toBe(p.id)
  const origin = restored.messages[0].replyTarget!
  expect(locateReply(restored, origin)?.comment.id).toBe(comment.id)
  expect(locateReply(restored, origin)?.entry.id).toBe(entry.id)
  expect(appendReply(restored, preview, '跨项目尝试')).toBe(false)
  expect(
    appendReply(
      restored,
      replyPreview(
        restored,
        restored.submissions[0],
        restored.submissions[0].comments[0],
        restored.messages[0],
      ),
      '已确认',
    ),
  ).toBe(true)
  expect(comment.reply).toBe('我的回复')
})

it('同名意见和其他轮次不能误用回复，仍支持旧版普通对话，保留原文并只追加一次', async () => {
  const { p, entry, comment, other, target, message, preview } = await setup()
  p.review = { submissionId: entry.id, commentId: other.id, filter: 'pending', query: '不存在' }
  expect(eligibleReply(message, entry, other)).toBe(false)
  expect(eligibleReply({ ...message, replyTarget: undefined }, entry, other)).toBe(true)
  expect(eligibleReply(message, { ...entry, round: 2 }, comment)).toBe(false)
  expect(eligibleReply(message, { ...entry, id: 'other' }, comment)).toBe(false)
  expect(eligibleReply({ ...message, busy: true }, entry, comment)).toBe(false)
  expect(eligibleReply({ ...message, error: '停止' }, entry, comment)).toBe(false)
  expect(locateReply(p, { ...target, draftId: 'wrong' })).toBeUndefined()
  expect(replyHit(p, entry, comment).review).toMatchObject({
    submissionId: entry.id,
    commentId: comment.id,
    filter: 'pending',
    query: undefined,
  })
  expect(appendReply(p, preview, '我的回复')).toBe(false)
  expect(appendReply(p, preview, '  修订后的回答  ')).toBe(true)
  expect(comment.reply).toBe('我的回复\n\n修订后的回答')
  expect(comment.resolved).toBe(false)
  expect(other.reply).toBe('另一条意见')
  expect(message.answer).toBe('已补写')
  expect(message.replyTarget?.applied).toBe(true)
  expect(appendReply(p, replyPreview(p, entry, comment, message), '再次写入')).toBe(false)
})

it('预览期间实验、正文、意见、回复和对话有变化均拒绝原操作', async () => {
  const { p, entry, comment, block, run, message, preview, target } = await setup()
  async function changed() {
    expect(await replyKey(replyPreview(p, entry, comment, message).state)).not.toBe(target.baseline)
    expect(appendReply(p, preview, '拟追加内容')).toBe(false)
  }
  run.result = '样本共 30 份'
  await changed()
  run.result = '样本共 24 份'
  block.text = '其他正文'
  await changed()
  block.text = '已补充结果。'
  comment.text = '新意见'
  await changed()
  comment.text = '补充结果'
  comment.reply = '新回复'
  await changed()
  comment.reply = '我的回复'
  message.answer = '另一份回答'
  expect(appendReply(p, preview, '拟追加内容')).toBe(false)
  p.messages = []
  expect(appendReply(p, preview, '拟追加内容')).toBe(false)
  expect(comment.reply).toBe('我的回复')
})

it('复制意见后冻结新稿仍按最早意见对应的送审原文对照，旧轮只读，转投不跨刊追溯', async () => {
  const { p, entry, block, message, preview, target } = await setup()
  const next = { deadline: '', carry: true, transfer: false, venue: entry.venue }
  expect(advance(p, entry.id, next)).toBe(true)
  expect(locateReply(p, target)?.locked).toBe(true)
  expect(appendReply(p, preview, '归档后追加')).toBe(false)
  const second = p.submissions[0]
  const copy = second.comments[0]
  expect(eligibleReply(message, second, copy)).toBe(false)
  expect(reviewCopy(p, second, copy)).toBe(entry.snapshot)
  expect(saveSubmittedCopy(second, p.drafts[0], p)).toBe(true)
  expect(reviewCopy(p, second, copy)).toBe(entry.snapshot)
  expect(reviewCopy(p, second, { ...copy, originSubmissionId: undefined })).toBe(second.snapshot)
  block.text = '第三版'
  expect(advance(p, second.id, next)).toBe(true)
  const third = p.submissions[0]
  expect(saveSubmittedCopy(third, p.drafts[0], p)).toBe(true)
  const materials = replyRequest(p, third, third.comments[0]).materials
  expect(materials.find((m) => m.label === '送审原文')?.text).toBe('送审原句')
  expect(materials.find((m) => m.label === '当前段落')?.text).toBe('第三版')
  expect(advance(p, third.id, { ...next, transfer: true, venue: '另一刊' })).toBe(true)
  expect(p.submissions[0].comments).toEqual([])
  expect(reviewCopy(p, p.submissions[0], copy)).toBeUndefined()
})
