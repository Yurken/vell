import { useEffect, useRef } from 'react'
import { studyOfRun } from './studyRun'
import { RunAttachments } from './RunAttachments'
import type { Project, Run, Source, Attachment, EditProject } from '../../shared/model'
import { Cite } from '../../shared/ui'
import { ConditionValues } from './RunConditions'
import { SnapshotFiles } from './SnapshotFiles'
export function RunDetails({
  project,
  run,
  resultRange,
  openRelated,
  onStudy,
  openSource,
  edit,
  insertImage,
  openPaper,
}: {
  openPaper?: (id: string) => void
  edit?: EditProject
  insertImage?: (file: Attachment) => void
  project: Project
  run: Run
  resultRange?: { start: number; end: number }
  openRelated?: (id: string) => void
  onStudy?: (studyId: string, source: Source) => void
  openSource: (s: Source) => void
}) {
  const study = studyOfRun(project, run)
  const selected = useRef<HTMLElement>(null)
  useEffect(() => {
    if (resultRange) selected.current?.scrollIntoView({ block: 'center' })
  }, [run.id, resultRange])
  const plan = project.plans?.find((item) => item.id === run.planId)
  const before = project.runs.find((item) => item.id === run.previousId)
  const next = openRelated ? project.runs.filter((r) => r.previousId === run.id) : []
  const snapshot = project.codeSnapshots?.find((item) => item.id === run.codeSnapshotId)
  return (
    <div className="stack">
      <dl className="exp-summary">
        <dt>实验名称</dt>
        <dd>{run.name}</dd>
        <dt>实验状态</dt>
        <dd>{run.status ?? '已记录'}</dd>
        {run.status === '失败' && (
          <>
            <dt>失败原因</dt>
            <dd>{run.failure || '待补充'}</dd>
          </>
        )}
        {plan && (
          <>
            <dt>研究计划</dt>
            <dd>{plan.versions[0]?.text}</dd>
          </>
        )}
        {before && (
          <>
            <dt>{run.outcome ? '原实验计划' : run.retry ? '复跑自' : '上一版'}</dt>
            <dd>
              {openRelated ? (
                <button className="link exp-linked" onClick={() => openRelated(before.id)}>
                  {before.name}
                </button>
              ) : (
                before.name
              )}
            </dd>
          </>
        )}
        {next.length > 0 && openRelated && (
          <>
            <dt>后续记录</dt>
            <dd className="stack">
              {next.map((r) => (
                <button className="link exp-linked" key={r.id} onClick={() => openRelated(r.id)}>
                  {r.name} · {r.status ?? '已记录'}
                </button>
              ))}
            </dd>
          </>
        )}
        <dt>记录时间</dt>
        <dd>{new Date(run.created).toLocaleString('zh-CN')}</dd>
        <dt>参数</dt>
        <dd>{run.config || '—'}</dd>
        <ConditionValues run={run} />
        {run.expected && run.status !== '计划中' && (
          <>
            <dt>预期结果</dt>
            <dd>{run.expected}</dd>
          </>
        )}
        <dt>{run.status === '失败' ? '中断前记录' : run.status === '计划中' ? '预期结果' : '结果'}</dt>
        <dd>
          {resultRange ? (
            <>
              {run.result.slice(0, resultRange.start)}
              <mark ref={selected}>{run.result.slice(resultRange.start, resultRange.end)}</mark>
              {run.result.slice(resultRange.end)}
            </>
          ) : (
            run.result || '未记录'
          )}
        </dd>
      </dl>
      {run.fromStudy &&
        onStudy &&
        (study ? (
          <button className="link" onClick={() => onStudy(study.record.id, study.source)}>
            查看复现提纲 · 第 {study.source.page} 页
          </button>
        ) : (
          <span className="muted">复现提纲已移除</span>
        ))}
      {run.source && <Cite project={project} source={run.source} onOpen={openSource} />}
      {snapshot && (
        <details className="exp-code-inline">
          <summary>代码快照 · {snapshot.name}</summary>
          <SnapshotFiles snapshot={snapshot} />
        </details>
      )}
      {run.log && (
        <details>
          <summary>运行日志</summary>
          <pre className="exp-log">{run.log}</pre>
        </details>
      )}
      <RunAttachments
        key={project.id + ':' + run.id}
        project={project}
        openPaper={openPaper}
        run={run}
        edit={edit}
        insertImage={insertImage}
      />
    </div>
  )
}
