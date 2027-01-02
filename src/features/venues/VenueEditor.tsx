import { useState } from 'react'
import { Dialog, TaskPanel } from '../../shared/ui'
import type { VenueRow } from './directory'
import { kindLabels, venueKey, venueError } from './shared'
import type { Venue } from './types'

type Props = {
  row?: VenueRow
  today: string
  close: () => void
  save: (next: Venue, choose: boolean) => string
  remove: (previous: Venue) => string
}
export function VenueEditor({ row, today, close, save, remove }: Props) {
  const [fields, setFields] = useState<Venue>(() => row?.venue ?? { id: '', name: '' })
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const linked = !!(row?.history.length || row?.works.length)
  const bind = (key: 'name' | 'url' | 'deadline' | 'note') => ({
    className: 'field',
    value: fields[key] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setError('')
      setFields({ ...fields, [key]: e.target.value })
    },
  })
  function submit(choose: boolean) {
    const issue = venueError(fields)
    if (issue) setError(issue)
    else {
      const result = save(fields, choose)
      if (result) setError(result)
    }
  }
  return (
    <TaskPanel
      draft={{ ...fields, followed: !!fields.followed }}
      title={row ? '编辑刊会' : '添加刊会'}
      onClose={close}
    >
      <form
        className="stack venues-form"
        onSubmit={(e) => {
          e.preventDefault()
          submit(false)
        }}
      >
        <label>
          刊会名称
          <input {...bind('name')} data-focus required placeholder="期刊或会议全称" />
        </label>
        {linked && venueKey(fields.name) !== row?.key && (
          <span className="hint">改名仅更新目录，原文献与投稿记录仍归入旧名称。</span>
        )}
        <div className="row wrap">
          <label className="fill">
            类型
            <select
              className="field"
              value={fields.kind ?? ''}
              onChange={(e) => setFields({ ...fields, kind: (e.target.value || undefined) as Venue['kind'] })}
            >
              <option value="">未分类</option>
              {Object.entries(kindLabels).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="fill">
            截止日期
            <input {...bind('deadline')} type="date" />
          </label>
        </div>
        {fields.deadline && fields.deadline < today && (
          <span className="red">已过截止日期，选择时将留空日期。</span>
        )}
        <label>
          来源网址
          <input {...bind('url')} type="url" maxLength={2048} placeholder="https://" spellCheck={false} />
        </label>
        <label>
          备注
          <textarea {...bind('note')} rows={3} placeholder="征稿范围、时间与时区、投稿要求" />
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={!!fields.followed}
            onChange={(e) => setFields({ ...fields, followed: e.target.checked })}
          />
          关注此刊会
        </label>
        {error && (
          <span role="alert" className="red">
            {error}
          </span>
        )}
        <div className="actions">
          {row?.saved && (
            <button className="ghost red" type="button" onClick={() => setConfirm(true)}>
              移除记录
            </button>
          )}
          <div className="fill" />
          <button type="submit" className="btn" disabled={!fields.name.trim()}>
            保存刊会
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!fields.name.trim()}
            onClick={() => submit(true)}
          >
            保存并选择
          </button>
        </div>
      </form>
      {confirm && row?.saved && (
        <Dialog title="移除刊会记录" onClose={() => setConfirm(false)}>
          <span className="venues-text">
            将删除「{row.venue.name}」的目录资料和关注状态。
            {linked && '项目文献与投稿记录会保留，该刊会仍可从项目中查到。'}
          </span>
          <div className="actions">
            <button className="btn" onClick={() => setConfirm(false)}>
              取消
            </button>
            <button
              className="btn red"
              onClick={() => {
                const result = remove(row.saved!)
                if (result) {
                  setConfirm(false)
                  setError(result)
                }
              }}
            >
              确认移除
            </button>
          </div>
        </Dialog>
      )}
    </TaskPanel>
  )
}
