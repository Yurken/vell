import type { useCaptureTarget } from './useCaptureTarget'

export function CaptureTarget({ target: t }: { target: ReturnType<typeof useCaptureTarget> }) {
  const { id, name, label } = t.choice
  const stale = !!id && t.names.get(id) !== label
  return (
    <>
      <div className="row wrap">
        <label className="row fill">
          保存到
          <select
            aria-label="保存到项目"
            className="field fill"
            disabled={t.busy}
            style={{ minWidth: 0 }}
            value={stale ? 'stale:' + id : id}
            onChange={(e) => t.select(e.target.value)}
          >
            {stale && (
              <option disabled value={'stale:' + id}>
                重新选择项目
              </option>
            )}
            {[...t.names].map(([key, display]) => (
              <option key={key} value={key} disabled={t.blocked && key !== t.origin}>
                {display}
                {key === t.origin ? ' · 当前项目' : ''}
              </option>
            ))}
            <option value="" disabled={t.blocked}>
              新建项目…
            </option>
          </select>
        </label>
        {!id && (
          <input
            aria-label="新项目名称"
            className="field fill"
            maxLength={90}
            placeholder="新项目名称"
            value={name}
            disabled={t.busy}
            onChange={(e) => t.rename(e.target.value)}
          />
        )}
      </div>
      {t.issue && (!!id || !!name.trim() || t.blocked) && <div role="alert">{t.issue}</div>}
    </>
  )
}
