import { useState } from 'react'
import {
  ArrowRight,
  BookOpenText,
  ChevronRight,
  FlaskConical,
  Languages,
  SlidersHorizontal,
  Workflow,
} from 'lucide-react'
import type { StudyRecord, StudyTarget } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { languages } from '../preview/excerpts'
import type { ReaderProps } from './shared'
import { maxStudyPages, studyTarget, tasks, type StudyOptions, type Task } from './study'
import { rangeLabel, taskLabel } from './studyRecords'

type Runner = NonNullable<ReaderProps['studyRunner']>
type Props = {
  runner: Runner
  paperId: string
  page: number
  total: number
  close: () => void
  run: (target: StudyTarget) => void
  diagram?: (page: number) => void
  records: StudyRecord[]
  browse: () => void
  view: (id: string) => void
  initial?: StudyTarget
}
const icons = { 精读: BookOpenText, 翻译: Languages, 复现提纲: FlaskConical, 架构图解: Workflow }

export function StudyDialog({
  runner,
  paperId,
  page,
  total,
  close,
  run,
  diagram,
  records,
  browse,
  view,
  initial,
}: Props) {
  const [expanded, expand] = useState(!!initial)
  const [scope, choose] = useState<NonNullable<StudyOptions['scope']>>(initial ? 'range' : 'auto')
  const [first, setFirst] = useState(String(initial?.start ?? page))
  const [length, setLength] = useState(initial?.count ?? 1)
  const [language, setLanguage] = useState(initial?.language || languages[0])
  const start = Number(first)
  const limit = Math.max(1, Math.min(maxStudyPages, total - start + 1))
  const count = Math.min(length, limit)
  const valid = scope !== 'range' || (Number.isInteger(start) && start > 0 && start <= total)
  const last = records[0]
  const [error, warn] = useState('')
  function target(task: Task) {
    if (!valid) return
    const range =
      task === '架构图解'
        ? { scope: 'current' as const }
        : scope === 'range'
          ? { scope, start, count }
          : { scope }
    return studyTarget(paperId, scope === 'range' ? start : page, total, {
      task,
      ...range,
      ...(task === '翻译' && { language }),
    })
  }
  return (
    <TaskPanel
      title="研读文献"
      onClose={close}
      actions={
        records.length > 0 && (
          <button className="ghost" onClick={browse}>
            已保留 · {records.length}
          </button>
        )
      }
    >
      <div className="rd-study-launch">
        {tasks.map((task) => {
          const item = target(task)
          const Icon = icons[task]
          return (
            <button
              key={task}
              className="list-row"
              aria-label={task}
              aria-describedby="rd-study-destination"
              data-focus={task === (initial?.task ?? '精读') && !runner.issue ? '' : undefined}
              disabled={!item || runner.blocked || !!runner.issue}
              onClick={() => {
                if (!item) return
                try {
                  run(item)
                } catch (e) {
                  warn((e as Error).message)
                }
              }}
            >
              <Icon aria-hidden />
              <span className="fill">
                {task}
                {task === '翻译' && '为' + language}
              </span>
              <span className="muted">
                {item && (item.count === total && total > 1 ? '全文 · ' + total + ' 页' : rangeLabel(item))}
              </span>
              <ArrowRight aria-hidden />
            </button>
          )
        })}
      </div>
      {last && (
        <button className="list-row rd-study-latest" onClick={() => view(last.id)}>
          <span className="muted">最近研读</span>
          <span className="fill cut">
            {taskLabel(last)} · {rangeLabel(last)}
          </span>
          <ChevronRight aria-hidden />
        </button>
      )}
      <div className="row wrap rd-study-options">
        <button className="ghost" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          <SlidersHorizontal aria-hidden />
          范围与语言
        </button>
        <span className="fill" />
        {diagram && (
          <button className="ghost" onClick={() => diagram(page)}>
            选图或导入图解
          </button>
        )}
      </div>
      {expanded && (
        <div className="row wrap rd-study-controls">
          <label className="row">
            研读范围
            <select
              aria-label="研读范围"
              value={scope}
              onChange={(e) => choose(e.target.value as typeof scope)}
            >
              <option value="auto">自动</option>
              <option value="current">本页</option>
              {total <= maxStudyPages && <option value="full">全文</option>}
              <option value="range">指定页码</option>
            </select>
          </label>
          <label className="row">
            译为
            <select aria-label="目标语言" value={language} onChange={(e) => setLanguage(e.target.value)}>
              {[...new Set([...languages, language])].map((lang) => (
                <option key={lang}>{lang}</option>
              ))}
            </select>
          </label>
          {scope === 'range' && (
            <div className="row wrap rd-study-range">
              <label className="row">
                起始页
                <input
                  className="inline-value"
                  type="number"
                  min={1}
                  max={total}
                  aria-label="起始页"
                  value={first}
                  onChange={(e) => setFirst(e.target.value)}
                />
              </label>
              <label className="row">
                页数
                <select aria-label="页数" value={count} onChange={(e) => setLength(Number(e.target.value))}>
                  {Array.from({ length: limit }, (_, i) => (
                    <option key={i}>{i + 1}</option>
                  ))}
                </select>
              </label>
              <span className="muted">共 {total} 页</span>
            </div>
          )}
        </div>
      )}
      <div id="rd-study-destination" className="hint rd-study-destination">
        {!valid || error ? (
          <span role="alert">{!valid ? '请输入 1 至 ' + total + ' 之间的页码。' : error}</span>
        ) : runner.blocked ? (
          <span role="status">Vell 正在处理其他任务。</span>
        ) : runner.issue ? (
          <div className="row">
            <span className="fill">{runner.issue}</span>
            <button className="btn" onClick={runner.configure}>
              模型设置
            </button>
          </div>
        ) : (
          <>
            Vell 会自行查阅此 PDF，完成后自动保存。<div>{runner.destination}</div>
          </>
        )}
      </div>
    </TaskPanel>
  )
}

export function StudyProgress({
  runner,
  id,
  close,
  retry,
  adjust,
}: {
  runner: Runner
  id: string
  close: () => void
  retry: () => void
  adjust: () => void
}) {
  const job = runner.latest?.id === id ? runner.latest : undefined
  const read = job?.coverage?.pages.length ?? 0
  const total = job?.study?.count ?? 0
  const finish = () => {
    if (job?.busy) void runner.stop()
    close()
  }
  return (
    <TaskPanel title={job?.question ?? '研读文献'} onClose={finish}>
      {job?.busy ? (
        <>
          <div className="row muted" role="status">
            <span className="fill">
              {read === total ? '正在整理研读结果…' : job.tools?.at(-1) || '正在打开文献…'}
            </span>
            已读 {read} / {total} 页
          </div>
          <progress className="rd-study-progress" max={total} value={read} aria-label="研读进度" />
          <div className="actions">
            <button className="btn" onClick={finish}>
              停止研读
            </button>
            <button className="btn primary" data-focus onClick={close}>
              后台运行
            </button>
          </div>
        </>
      ) : (
        <>
          <p role="alert">{job?.error ?? '研读任务已结束，记录不可用。'}</p>
          <div className="actions">
            <button className="btn" onClick={adjust}>
              调整范围
            </button>
            <button className="btn primary" disabled={runner.blocked || !!runner.issue} onClick={retry}>
              重新研读
            </button>
          </div>
        </>
      )}
    </TaskPanel>
  )
}
