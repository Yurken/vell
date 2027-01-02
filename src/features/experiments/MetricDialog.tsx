import { useMemo, useState } from 'react'
import type { Project, EditProject } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { download } from '../../shared/files'
import { groupOptions, metricOptions, rules, summarize, type Rule } from './metricSummary'
import { reportCSV } from './metricReport'
import { MetricTables } from './MetricTables'
import { MetricInsert } from './MetricInsert'
import './metrics.css'

type Props = { project: Project; edit: EditProject; close: () => void; done: () => void }

function toggle(set: Set<string>, id: string) {
  const next = new Set(set)
  if (set.has(id)) next.delete(id)
  else next.add(id)
  return next
}

export function MetricDialog({ project, edit, close, done }: Props) {
  const [selected, setSelected] = useState(() => new Set(project.compareRuns))
  const [excluded, setExcluded] = useState(new Set<string>())
  const [field, setField] = useState('')
  const [selectedUnit, setUnit] = useState<string>()
  const [rule, setRule] = useState<Rule>(rules[0])
  const [groupBy, setGroupBy] = useState('group')
  const [preview, setPreview] = useState(false)
  const [query, setQuery] = useState('')
  const runs = project.runs
  const picked = useMemo(() => runs.filter((r) => selected.has(r.id)), [runs, selected])
  const options = useMemo(() => metricOptions(picked), [picked])
  const conditions = useMemo(() => groupOptions(runs), [runs])
  const metric = options.has(field) ? field : (options.keys().next().value ?? '')
  const units = options.get(metric) ?? new Set<string>()
  const unit =
    selectedUnit !== undefined && units.has(selectedUnit) ? selectedUnit : (units.values().next().value ?? '')
  const criteria = useMemo(
    () => ({ metric, unit, rule, groupBy, excluded }),
    [metric, unit, rule, groupBy, excluded],
  )
  const groups = useMemo(() => summarize(picked, criteria), [picked, criteria])
  const matches = runs.filter((run) =>
    [run.name, run.group, run.seed, run.config].some((s) =>
      s?.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  )
  const all = matches.every((r) => selected.has(r.id))
  function choose() {
    const ids = new Set(selected)
    for (const run of matches) {
      if (all) ids.delete(run.id)
      else ids.add(run.id)
    }
    setSelected(ids)
  }
  return (
    <TaskPanel placement="wide" title={preview ? '插入指标汇总' : '指标汇总'} onClose={close}>
      <div className="stack exp-metrics">
        {preview ? (
          <MetricInsert
            project={project}
            edit={edit}
            groups={groups}
            options={criteria}
            back={() => setPreview(false)}
            done={done}
          />
        ) : (
          <>
            <div className="row">
              <input
                className="field fill"
                aria-label="筛选运行"
                placeholder="搜索实验、条件或种子"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <span className="muted">已选 {picked.length} 条</span>
              <button className="btn" disabled={!matches.length} onClick={choose}>
                {all ? '取消全选' : '全选'}
              </button>
            </div>
            <div className="exp-metric-picker">
              {matches.map((run) => (
                <label className="list-row" key={run.id}>
                  <input
                    type="checkbox"
                    aria-label={'汇总 ' + run.name}
                    checked={selected.has(run.id)}
                    onChange={() => setSelected(toggle(selected, run.id))}
                  />
                  <span className="fill cut" title={run.name}>
                    {run.name}
                  </span>
                  <span className="muted cut">{run.group}</span>
                  <span className="muted">{run.status ?? '已记录'}</span>
                </label>
              ))}
              {!matches.length && <div className="empty">没有匹配的运行</div>}
            </div>
            {!!picked.length && (
              <>
                <div className="exp-metric-options">
                  <label>
                    分组依据
                    <select className="field" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
                      {Array.from(conditions, ([key, name]) => (
                        <option key={key} value={key}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    汇总指标
                    <select
                      className="field"
                      disabled={!metric}
                      value={metric}
                      onChange={(e) => {
                        setField(e.target.value)
                        setUnit(undefined)
                        setExcluded(new Set())
                      }}
                    >
                      {Array.from(options.keys(), (key) => (
                        <option key={key}>{key}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    单位
                    <select
                      className="field"
                      value={unit}
                      disabled={!units.size}
                      onChange={(e) => setUnit(e.target.value)}
                    >
                      {Array.from(units, (key) => (
                        <option key={key} value={key}>
                          {key || '无单位'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    聚合规则
                    <select className="field" value={rule} onChange={(e) => setRule(e.target.value as Rule)}>
                      {rules.map((key) => (
                        <option key={key}>{key}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {!metric && (
                  <div className="hint">
                    未找到数值观测。请在实验结果中按<strong>“指标 = 数值”</strong>记录。
                  </div>
                )}
                <MetricTables
                  groups={groups}
                  unit={unit}
                  exclude={(id) => setExcluded(toggle(excluded, id))}
                />
                <div className="actions">
                  <button
                    className="btn"
                    disabled={!metric}
                    onClick={() => download('实验指标汇总.csv', reportCSV(groups, criteria), 'text/csv')}
                  >
                    导出汇总 CSV
                  </button>
                  <button
                    className="btn primary"
                    disabled={!groups.some((group) => group.included.length)}
                    onClick={() => setPreview(true)}
                  >
                    汇总写入文稿
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </TaskPanel>
  )
}
