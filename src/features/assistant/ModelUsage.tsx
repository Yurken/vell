import { useState } from 'react'
import type { Workspace } from '../../shared/model'
import { modelUsage } from './profiles'
import { usageLabel } from './shared'

type Report = ReturnType<typeof modelUsage>['total']

function Coverage({ report }: { report: Report }) {
  return (
    <span className="muted">
      {report.rounds} 轮{report.partial > 0 && ' · 部分报告 ' + report.partial + ' 轮'}
      {report.missing > 0 && ' · 未报告 ' + report.missing + ' 轮'}
    </span>
  )
}

export function ModelUsage({ workspace }: { workspace: Workspace }) {
  const [project, setProject] = useState(workspace.active)
  const [days, setDays] = useState(0)
  const [now] = useState(() => new Date())
  const { models, total, undated } = modelUsage(workspace, project || undefined, days, now)
  return (
    <>
      <div className="row">
        <select
          className="field fill"
          aria-label="用量项目"
          value={project}
          onChange={(e) => setProject(e.target.value)}
        >
          <option value="">所有项目</option>
          {workspace.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          className="field fill"
          aria-label="用量时间范围"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          <option value="0">全部时间</option>
          <option value="1">今天</option>
          <option value="7">近 7 天</option>
          <option value="30">近 30 天</option>
        </select>
      </div>
      {total.rounds > 0 ? (
        <>
          <div className="row between wrap model-counts">
            <strong>Token · {usageLabel(total.usage)}</strong>
            <Coverage report={total} />
          </div>
          <div className="scroller results">
            {models.map((item) => (
              <div key={item.key} className="list-row model-counts">
                <div className="fill">
                  <div className="cut" title={item.model}>
                    {item.model}
                  </div>
                  <span className="muted">{item.provider}</span>
                </div>
                <div>
                  <div>{usageLabel(item.usage)}</div>
                  <Coverage report={item} />
                </div>
              </div>
            ))}
          </div>
          <p className="muted">按接口和模型汇总，仅统计保留对话中服务实际报告的 Token。</p>
        </>
      ) : (
        <p className="muted">此范围暂无对话。</p>
      )}
      {undated > 0 && <p className="muted">另有 {undated} 轮未记录日期，可在「全部时间」查看。</p>}
    </>
  )
}
