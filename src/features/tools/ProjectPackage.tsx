import { useState } from 'react'
import type { Project } from '../../shared/model'
import { originalLimit, packageScope, type PackageOptions } from './packageScope'

type Props = { project: Project; busy: boolean; save: (options: PackageOptions) => void }

export function ProjectPackage({ project, busy, save }: Props) {
  const [options, setOptions] = useState<PackageOptions>({})
  const scope = packageScope(project, options)
  const tooLarge = scope.originals && scope.bytes > originalLimit
  const size =
    scope.bytes < 1048576
      ? Math.ceil(scope.bytes / 1024) + ' KiB'
      : (scope.bytes / 1048576).toFixed(1) + ' MiB'
  const choices = [
    ['originals', '附带 PDF 原件', project.papers.length, size],
    [
      'reviews',
      '文献标注与筛选记录',
      scope.annotations + scope.screening,
      '标注 ' + scope.annotations + ' 条 · 已筛选 ' + scope.screening + ' 篇',
    ],
    ['details', '实验复现与失败记录', scope.experiments, scope.experiments + ' 次实验'],
  ] as const
  return (
    <>
      <div className="stack">
        <strong className="cut" title={project.name}>
          {project.name}
        </strong>
        <span>{scope.summary}</span>
        <p className="muted">
          包含研究计划、书目与对比、全部笔记、实验结果、文稿及出处原句。实验附件只含已插入文稿的图片。
        </p>
      </div>
      <div className="stack">
        {choices.map(([key, label, count, amount]) => (
          <label className="row wrap" key={key}>
            <span className="row">
              <input
                type="checkbox"
                aria-label={label}
                checked={scope[key]}
                disabled={busy || !count}
                onChange={(e) => setOptions({ ...options, [key]: e.target.checked })}
              />
              {label}
            </span>
            {!!count && <span className="muted">{amount}</span>}
          </label>
        ))}
      </div>
      {(scope.reviews || scope.details) && (
        <p>
          {scope.reviews && '附带标注原句、备注及历次筛选理由。'}
          {scope.details &&
            '附带参数、环境、版本、分组、种子、样本数、论文报告值、研究者解释、中断前记录和失败原因。请核对其中的路径或凭据。'}
        </p>
      )}
      <p className="muted">不含对话、模型设置、原始日志、代码仓库路径和代码快照。</p>
      {tooLarge && (
        <p role="alert" className="red">
          原件超过 160 MiB，请取消附带 PDF 或改用备份。
        </p>
      )}
      <div className="actions">
        <span className="fill muted" role="status">
          共 {scope.count} 个文件
        </span>
        <button className="btn primary" disabled={busy || tooLarge} onClick={() => save(options)}>
          导出 ZIP
        </button>
      </div>
    </>
  )
}
