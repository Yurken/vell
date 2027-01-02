import { CalendarDays } from 'lucide-react'
import type { Project } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import { horizon, periods, relativeDay, titleLimit } from './agenda'
import { useAgenda } from './useAgenda'
import './agenda.css'

type Props = { project: Project; open: (hit: Hit) => void; close: () => void }
export function AgendaDialog({ project, open, close }: Props) {
  const { rows, period, select, includeTitles, include, busy, error, save } = useAgenda(project)
  return (
    <TaskPanel title="研究日程" onClose={close}>
      <div className="row wrap">
        <div className="segments" role="group" aria-label="按期限筛选">
          {periods.map((name) => (
            <button
              key={name}
              aria-pressed={name === period}
              title={name === '临近' ? '今天至 ' + horizon + ' 天后' : undefined}
              onClick={() => select(name)}
            >
              {name === '临近' ? name + ' · ' + horizon + ' 天' : name}
            </button>
          ))}
        </div>
        <span className="fill" />
        <span className="muted" role="status">
          {rows.length} 项
        </span>
      </div>
      <div className="scroller agenda-list" key={period}>
        {rows.map(({ key, date, days, hit }) => (
          <button className="list-row" key={key} onClick={() => open(hit)}>
            <time dateTime={date}>{date}</time>
            <span className="agenda-name">
              <span className="cut" title={hit.title}>
                {hit.title}
              </span>
              <span className="muted cut">{hit.category}</span>
            </span>
            <span className={days < 0 ? 'red' : days === 0 ? 'blue' : 'muted'}>{relativeDay(days)}</span>
          </button>
        ))}
        {!rows.length && (
          <div className="empty">{period === '全部' ? '暂无待办日程' : '暂无' + period + '事项'}</div>
        )}
      </div>
      <div className="row wrap">
        <label className="row">
          <input
            type="checkbox"
            checked={includeTitles}
            disabled={busy}
            onChange={(e) => include(e.target.checked)}
          />
          包含计划标题和刊会名称
        </label>
        <span className="fill" />
        <button className="btn" disabled={!rows.length || busy} onClick={save}>
          <CalendarDays />
          导出日历
        </button>
      </div>
      {includeTitles && <span className="hint">计划标题取首个非空行，最多 {titleLimit} 个字符。</span>}
      {error && (
        <div className="red" role="alert">
          未能生成日历，请重试。
        </div>
      )}
    </TaskPanel>
  )
}
