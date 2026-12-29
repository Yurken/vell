// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { createProject, type EditProject, type Run, type Submission } from '../../shared/model'
import { replyAddress } from '../submission/replyOrigin'
import { beginSupplement } from '../submission/supplement'
import { ExperimentDetails } from './ExperimentDetails'
import { ExperimentEntry } from './ExperimentEntry'
import { SupplementPanel } from './SupplementPanel'
import { useLogImport } from './useLogImport'
import { useSupplement } from './useSupplement'

const plan: Run = {
  id: 'plan',
  name: '复现',
  created: 1,
  config: '参数',
  log: '',
  result: '预计90%',
  status: '计划中',
}
const failure: Run = {
  ...plan,
  id: 'failure',
  previousId: plan.id,
  outcome: true,
  status: '失败',
  created: 2,
  result: '中断80%',
}
const retry: Run = {
  ...plan,
  id: 'retry',
  previousId: failure.id,
  retry: true,
  created: 3,
  result: '',
}
const unrelated: Run = { ...plan, id: 'other', name: '对照', status: '已记录', result: '72%' }

function setup() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const project = createProject('项目')
  project.runs = [unrelated, plan]
  const entry: Submission = {
    id: 'entry',
    draftId: project.draftId,
    venue: '会议',
    status: '返修',
    deadline: '',
    comments: ['c1', 'c2'].map((id) => ({ id, text: '请复现', reply: '原稿', resolved: false })),
  }
  project.submissions = [entry]
  beginSupplement(project, replyAddress(entry, entry.comments[0]))
  const task = project.supplement!
  const edit: EditProject = (apply) => apply(project)
  const openRelated = vi.fn()
  function Panel() {
    const flow = useSupplement(project, edit, vi.fn())
    return <SupplementPanel project={project} flow={flow} openRelated={openRelated} />
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  const render = (content: ReactNode = <Panel />) => act(async () => root.render(content))
  const dispose = () => act(async () => root.unmount())
  const button = (label: string) =>
    Array.from(host.querySelectorAll('button')).find((b) => b.textContent === label)
  const click = (label: string) => act(async () => button(label)!.click())
  const select = (name: string) => host.querySelector<HTMLSelectElement>('select[aria-label="' + name + '"]')
  const choose = (name: string, value: string) =>
    act(async () => {
      const field = select(name)!
      field.value = value
      field.dispatchEvent(new Event('change', { bubbles: true }))
    })
  return { project, task, entry, edit, host, button, click, select, choose, render, dispose, openRelated }
}

afterEach(() => vi.unstubAllGlobals())

it('默认定位最近复跑计划，手动查看其他分支不改候选，新结果登记后更新进度', async () => {
  const { project, task, host, openRelated, click, select, choose, render, dispose } = setup()
  try {
    await render()
    await choose('跟踪实验', plan.id)
    expect(task.planRunId).toBe(plan.id)
    const second: Run = { ...failure, id: 'second', created: 4 }
    project.runs = [second, retry, failure, unrelated, plan]
    await render()
    expect(host.textContent).not.toMatch(/预计90%|中断80%|参数/)
    expect(select('补充实验结果')).toBeNull()
    expect(select('跟踪记录')?.value).toBe(second.id)
    expect(host.textContent).toContain('待复跑')
    await choose('跟踪记录', retry.id)
    expect(host.textContent).toContain('待登记结果')
    await click('查看进度')
    expect(openRelated).toHaveBeenCalledWith(retry.id)
    expect(task.candidateId).toBeUndefined()
    project.runs = [
      { ...unrelated, id: 'success', previousId: retry.id, outcome: true, created: 5 },
      ...project.runs,
    ]
    await render()
    expect(select('跟踪记录')?.value).toBe('success')
    expect(host.textContent).toContain('待核对结果')
    expect(Array.from(select('补充实验结果')!.options, (o) => o.value)).toEqual(['', 'success'])
    const comment = project.submissions[0].comments[0]
    comment.runId = 'success'
    comment.reply = '「对照」\n72%'
    await render()
    expect(host.textContent).toContain('已在回复中引用')
    expect(select('补充实验结果')).toBeNull()
  } finally {
    await dispose()
  }
})

it('切换确认时原候选已改变则拒绝清空，进入过期跟踪仍能明确解除', async () => {
  const { task, host, project, click, select, choose, render, dispose } = setup()
  try {
    task.candidateId = unrelated.id
    await render()
    await choose('跟踪实验', plan.id)
    expect(host.textContent).toContain('已选结果将清空')
    delete task.candidateId
    await click('确认更改')
    expect(host.querySelector('[role=alert]')).toBeTruthy()
    expect(task.planRunId).toBeUndefined()
    task.planRunId = 'missing'
    project.runs = [unrelated]
    await render()
    expect(select('补充实验结果')).toBeNull()
    await click('解除跟踪')
    await click('确认解除')
    expect(task.planRunId).toBeUndefined()
    expect(select('跟踪实验')).toBeNull()
    expect(select('补充实验结果')?.value).toBe('')
  } finally {
    await dispose()
  }
})

it('锁定的计划和失败记录可继续登记、复跑，其他实验不提供写回入口', async () => {
  const { task, project, edit, host, render, button, click, dispose, openRelated } = setup()
  task.planRunId = plan.id
  const change = vi.fn()
  const details = (run: Run) =>
    render(
      <ExperimentDetails
        project={project}
        run={run}
        edit={edit}
        change={change}
        go={vi.fn()}
        prepare={vi.fn()}
        openRelated={openRelated}
        onInsertRun={vi.fn()}
        openSource={vi.fn()}
        previewReply={vi.fn()}
        close={vi.fn()}
      />,
    )
  try {
    await details(plan)
    expect(host.textContent).toContain('副本不参与跟踪')
    expect(button('编辑')).toBeUndefined()
    expect(button('登记结果')).toBeTruthy()
    project.runs = [failure, ...project.runs]
    await details(failure)
    expect(button('编辑')).toBeUndefined()
    await click('计划复跑')
    expect(change).toHaveBeenCalledWith(
      expect.objectContaining({ retry: true, previousId: failure.id, result: '' }),
    )
    await details(unrelated)
    expect(button('引用到审稿回复')).toBeUndefined()
  } finally {
    await dispose()
  }
})

it('保存表单时只能向打开表单时的任务建议实测，不影响新意见', async () => {
  const { project, task, entry, host, edit, render, dispose } = setup()
  const row = { name: '测量', result: '82%', config: '', log: '' }
  function Form() {
    const logs = useLogImport()
    return <ExperimentEntry project={project} logs={{ ...logs, record: row }} edit={edit} notify={vi.fn()} />
  }
  const save = () =>
    act(async () => {
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
  try {
    await render(<Form />)
    beginSupplement(project, replyAddress(entry, entry.comments[1]), task.id)
    await render(<Form />)
    await save()
    expect(project.runs[0].result).toBe('82%')
    expect(project.supplement?.candidateId).toBeUndefined()
    await render(<Form key="new" />)
    await save()
    expect(project.supplement?.candidateId).toBe(project.runs[0].id)
    expect(entry.comments.map((c) => c.reply)).toEqual(['原稿', '原稿'])
  } finally {
    await dispose()
  }
})
