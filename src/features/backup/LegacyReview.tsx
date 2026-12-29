import { useState } from 'react'
import { download } from '../../shared/files'
import type { AttachmentReview } from './legacyAttachments'
export type MigrationReport = {
  grouped?: boolean
  regroup?: (grouped: boolean) => void
  title: string
  issues: string[]
  counts: Record<string, number>
  bytes: number
  mapped: number
  attachments: AttachmentReview[]
}

export function LegacyGrouping({
  report,
  change,
  busy,
}: {
  report: MigrationReport
  change: (grouped: boolean) => void
  busy: boolean
}) {
  if (!report.regroup) return null
  return (
    <label className="row">
      <input
        type="checkbox"
        disabled={busy}
        checked={!!report.grouped}
        onChange={(e) => change(e.target.checked)}
      />
      按顶层研究主题拆分项目
    </label>
  )
}
type Props = { report: MigrationReport; summary: string; counts: string }
export function inspectionText({ report: r, summary, counts }: Props) {
  return [
    'Vell · 试迁移预览',
    r.title + ' · 可导入 ' + r.mapped + ' 条记录',
    r.grouped ? '按顶层研究主题拆分项目' : '合并为一个项目',
    counts,
    '',
    summary,
    ...r.issues,
    ...(r.attachments.length
      ? [
          '',
          '实验附件',
          ...r.attachments.map((a) =>
            [a.status, a.experiment, a.name].map((t) => t.replace(/[\n\r\t]/g, ' ')).join('　'),
          ),
        ]
      : []),
    '',
    '预览不写入旧库。确认后将创建独立项目副本。',
  ].join('\n')
}
export function LegacyReview(props: Props) {
  const { report } = props
  const [only, filter] = useState(false)
  const [shown, more] = useState(20)
  const list = report.attachments
  const skipped = list.filter((a) => a.skipped)
  const rows = only ? skipped : list
  return (
    <>
      {!!list.length && (
        <details>
          <summary>
            实验附件 · 可导入 {list.length - skipped.length} / {list.length}
          </summary>
          {!!skipped.length && (
            <label className="row">
              <input type="checkbox" checked={only} onChange={(e) => filter(e.target.checked)} />
              只看未导入项
            </label>
          )}
          {rows.slice(0, shown).map((row, i) => (
            <div className="row" key={i} style={{ paddingBlock: 5 }}>
              <span className="fill">
                {row.experiment} / {row.name}
              </span>
              <span className={row.skipped ? 'red' : 'muted'}>{row.status}</span>
            </div>
          ))}
          {shown < rows.length && (
            <button className="ghost" onClick={() => more(shown + 50)}>
              显示更多
            </button>
          )}
        </details>
      )}
      <button className="link" onClick={() => download('Vell-试迁移清单.txt', inspectionText(props))}>
        导出核对清单
      </button>
    </>
  )
}
