import { Fragment } from 'react'
import { GithubAddress } from '../tools/GithubAddress'
import type { Run } from '../../shared/model'
import type { RunInput } from './shared'

const metadata = [
  ['group', '分组条件'],
  ['seed', '随机种子'],
  ['sampleCount', '样本数'],
  ['unit', '默认单位'],
  ['reported', '论文报告值'],
  ['interpretation', '研究者解释'],
  ['repository', '代码仓库或目录'],
  ['revision', '代码版本'],
  ['environment', '运行环境'],
  ['dataVersion', '数据版本'],
] as const

export function RunConditions({ run, change }: { run: RunInput; change: (r: RunInput) => void }) {
  return (
    <details
      open={
        !!run.reported ||
        !!run.repository ||
        !!run.revision ||
        !!run.group ||
        !!(run.outcome && (run.seed || run.sampleCount || run.unit))
      }
    >
      <summary>复现条件与代码</summary>
      <div className="exp-fields">
        {metadata.map(([key, title]) => (
          <label key={key}>
            {title}
            {key === 'interpretation' ? (
              <textarea
                className="field"
                rows={2}
                value={run[key] ?? ''}
                onChange={(e) => change({ ...run, interpretation: e.target.value })}
              />
            ) : key === 'sampleCount' ? (
              <input
                className="field"
                type="number"
                min={1}
                max={Number.MAX_SAFE_INTEGER}
                step={1}
                value={run.sampleCount ?? ''}
                onChange={(e) =>
                  change({ ...run, sampleCount: e.target.value ? Number(e.target.value) : undefined })
                }
              />
            ) : (
              <input
                className="field"
                value={run[key] ?? ''}
                placeholder={key === 'unit' ? '仅用于未标单位的指标' : undefined}
                onChange={(e) => change({ ...run, [key]: e.target.value })}
              />
            )}
          </label>
        ))}
      </div>
    </details>
  )
}

export function ConditionValues({ run }: { run: Run }) {
  return metadata.map(([key, title]) =>
    run[key] !== undefined && run[key] !== '' ? (
      <Fragment key={key}>
        <dt>{title}</dt>
        <dd>
          {key === 'repository' && run.repository ? <GithubAddress value={run.repository} /> : run[key]}
        </dd>
      </Fragment>
    ) : null,
  )
}
