import { expect, test } from 'vitest'
import { createProject, currentDraft, newBlock, type Submission } from '../../shared/model'
import { conditionReply, confirmConditions } from './conditionReply'
import { recordsFor, reviewTarget } from './reviewEvidence'
import { refreshReviews } from './reviewState'

function setup() {
  const project = createProject('实验核对')
  const draft = currentDraft(project)
  draft.blocks = [newBlock('方法采用对照组。'), newBlock('讨论')]
  const entry: Submission = {
    id: 's',
    draftId: draft.id,
    status: '返修',
    venue: '研究进展',
    round: 1,
    deadline: '',
    comments: [
      {
        id: 'a',
        text: '请说明样本量。',
        reply: '保留原稿。',
        resolved: true,
        runId: 'before',
        blockId: draft.blocks[1].id,
      },
    ],
  }
  const comment = entry.comments[0]
  project.review = { submissionId: entry.id, commentId: comment.id, filter: 'resolved', query: '样本' }
  project.submissions.push(entry)
  project.runs = [109, 317].map((sampleCount, i) => ({
    id: i ? 'after' : 'before',
    name: '对照试验',
    sampleCount,
    created: i,
    seed: '0',
    result: '准确率 = 85%',
    config: 'private config',
    log: 'private log',
    environment: 'private environment',
  }))
  const { runs, paragraphs } = recordsFor(project, entry, comment)
  const selection = { target: reviewTarget(project, entry, comment), run: runs[1], paragraph: paragraphs[0] }
  return { project, draft, entry, comment, selection }
}

test('只追加选中条件，可同时确认段落和同名实验，核对后保持选中及筛选词', () => {
  const { project, entry, draft, comment, selection } = setup()
  const expected = '保留原稿。\n\n「对照试验」\n样本数 317'
  expect(conditionReply(comment.reply, selection.run, ['sampleCount'])).toBe(expected)
  const unchanged = structuredClone({ draft, runs: project.runs })
  expect(confirmConditions(project, selection, ['sampleCount'])).toBe(true)
  expect(comment).toMatchObject({
    runId: 'after',
    blockId: draft.blocks[0].id,
    reply: expected,
    resolved: false,
  })
  expect(project.review).toMatchObject({ commentId: comment.id, query: '样本', filter: 'all' })
  expect({ draft, runs: project.runs }).toEqual(unchanged)
  const again = {
    target: reviewTarget(project, entry, comment),
    run: recordsFor(project, entry, comment).runs[1],
  }
  expect(confirmConditions(project, again, ['sampleCount'])).toBe(false)
  expect(confirmConditions(project, again, ['sampleCount', 'seed'])).toBe(true)
  expect(comment.reply).toBe(expected + '\n随机种子 0')
})

test('变更核对范围、实验条件、原关联、正文或意见后整次操作失效，不能局部改写', () => {
  type Fixture = ReturnType<typeof setup>
  const edits: ((f: Fixture) => void)[] = [
    ({ project }) => {
      project.runs[1].sampleCount = 44
    },
    ({ project }) => {
      project.runs[1].result = '92%'
    },
    ({ project }) => {
      project.runs[1].status = '失败'
    },
    ({ project }) => {
      project.runs[1].name = '另一实验'
    },
    ({ project }) => {
      project.runs[0].sampleCount = 130
    },
    ({ project }) => {
      project.runs.pop()
    },
    ({ project }) => {
      project.review!.commentId = 'other'
    },
    ({ project, entry }) => {
      project.submissions.push({ ...entry, id: 'next', previousId: entry.id, comments: [] })
    },
    ({ draft }) => {
      draft.blocks[0].text = '修改'
    },
    ({ draft }) => {
      draft.blocks[1].text = '修订'
    },
    ({ comment }) => {
      comment.reply += '新增'
    },
    ({ comment }) => {
      comment.text = '更新意见'
    },
    ({ entry }) => {
      entry.round = 3
    },
    ({ selection }) => {
      selection.run.conditions![0].value = '1000'
    },
  ]
  for (const edit of edits) {
    const f = setup()
    edit(f)
    const before = structuredClone(f.project)
    expect(confirmConditions(f.project, f.selection, ['sampleCount'])).toBe(false)
    expect(f.project).toEqual(before)
  }
})

test('空选、重复选和缺值不会更换原关联。已核对的样本数变化触发重审，保留旧回复', () => {
  const { project, comment, selection } = setup()
  expect(confirmConditions(project, selection, [])).toBe(false)
  expect(confirmConditions(project, selection, ['revision'])).toBe(false)
  expect(confirmConditions(project, selection, ['sampleCount', 'sampleCount'])).toBe(false)
  expect(comment.runId).toBe('before')
  expect(confirmConditions(project, selection, ['sampleCount'])).toBe(true)
  comment.resolved = true
  const before = structuredClone(project)
  project.runs[1].sampleCount = 404
  refreshReviews(before, project)
  expect(comment.resolved).toBe(false)
  expect(comment.recheck).toBe('关联实验已变更')
  expect(comment.reply).toContain('样本数 317')
  expect(comment.reply).not.toContain('404')
})

test('更换同名实验后另起一组，保留原条件，防止不同来源的条件合并', () => {
  const { project, entry, comment, selection } = setup()
  comment.reply = '「对照试验」\n样本数 109'
  selection.target = reviewTarget(project, entry, comment)
  expect(confirmConditions(project, selection, ['seed'])).toBe(true)
  expect(comment.reply).toBe('「对照试验」\n样本数 109\n\n「对照试验」\n随机种子 0')
})
