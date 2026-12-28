import { counts, seeds } from './metricReport'
import { displayValue, type Group } from './metricSummary'

export function MetricTables({
  groups,
  unit,
  exclude,
}: {
  groups: Group[]
  unit: string
  exclude: (id: string) => void
}) {
  return (
    <>
      <div className="exp-table-wrap">
        <table className="exp-table" aria-label="分组汇总">
          <thead>
            <tr>
              {['条件', '聚合值', '纳入 / 总数', '失败', '其他排除', '每次样本数', '随机种子'].map(
                (label) => (
                  <th key={label}>{label}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <tr key={group.name}>
                <td>{group.name}</td>
                <td>{displayValue(group, unit)}</td>
                <td>
                  {group.included.length} / {group.rows.length}
                </td>
                <td>{group.failures}</td>
                <td>{group.excluded}</td>
                <td>{counts(group)}</td>
                <td>{seeds(group)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="exp-table-wrap">
        <table className="exp-table" aria-label="运行明细">
          <thead>
            <tr>
              {['实验', '论文报告值', '观测值', '研究者解释', '随机种子', '样本数', '纳入情况'].map(
                (label) => (
                  <th key={label}>{label}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {groups.map((group) =>
              group.rows.map(({ run, reason, metric, seed }) => (
                <tr key={run.id}>
                  <td>
                    {run.name}
                    <br />
                    <small className="muted">{group.name}</small>
                  </td>
                  <td>{run.reported || '—'}</td>
                  <td>{metric?.label ?? '—'}</td>
                  <td>{run.interpretation || '—'}</td>
                  <td>{seed || '—'}</td>
                  <td>{run.sampleCount ?? '—'}</td>
                  <td>
                    {reason || '纳入'}
                    {(!reason || reason === '手动排除') && (
                      <button
                        className="link"
                        aria-label={(reason ? '恢复纳入 ' : '排除 ') + run.name}
                        onClick={() => exclude(run.id)}
                      >
                        {reason ? '恢复' : '排除'}
                      </button>
                    )}
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}
