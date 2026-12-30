import type { Message } from '../../shared/model'
import { ToolbarIcon } from '../../shared/ToolbarButton'

type Usage = NonNullable<Message['context']> | { used: number; capacity: number }

function reading(stats: Usage) {
  const used = 'estimated' in stats ? (stats.used ?? stats.estimated) : stats.used
  const percent = (100 * used) / stats.capacity
  const label = percent > 0 && percent < 1 ? '<1' : Math.round(percent)
  const source = !used ? '当前对话' : stats.used == null ? '问题与历史约' : '最近一次请求'
  const details = [
    ('estimated' in stats ? '上下文已用约 ' : '上下文已用 ') + label + '%',
    source + ' ' + used.toLocaleString() + ' / ' + stats.capacity.toLocaleString() + ' Token',
  ]
  if ('history' in stats && (stats.history || stats.summarized || stats.pruned)) {
    details.push(
      [
        stats.history > 0 && '近期问答 ' + stats.history + ' 轮',
        stats.summarized > 0 && '早期摘要 ' + stats.summarized + ' 轮',
        !!stats.pruned && '另精简 ' + stats.pruned + ' 项',
      ]
        .filter(Boolean)
        .join(' · '),
    )
  }
  return { percent, title: details.join('\n') }
}

export function ContextMeter({ stats, pending }: { stats?: Usage; pending: string }) {
  const { percent, title } = stats ? reading(stats) : { percent: 0, title: pending }
  return (
    <ToolbarIcon label="上下文用量" title={title} aria-description={title} showHintOnPress>
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none" strokeWidth="2.4" aria-hidden="true">
        <circle
          cx="10"
          cy="10"
          r="7.5"
          stroke="currentColor"
          strokeOpacity={stats ? 0.28 : 0.5}
          strokeDasharray={stats ? undefined : '3.1 1.61'}
        />
        {percent > 0 && (
          <circle
            cx="10"
            cy="10"
            r="7.5"
            pathLength="100"
            stroke={percent >= 90 ? 'var(--red)' : 'currentColor'}
            strokeDasharray={Math.min(100, percent) + ' 100'}
            transform="rotate(-90 10 10)"
          />
        )}
      </svg>
    </ToolbarIcon>
  )
}
