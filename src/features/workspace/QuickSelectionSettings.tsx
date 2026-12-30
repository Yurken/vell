import { isTauri } from '@tauri-apps/api/core'
import { useShortcutSettings } from './useCaptureShortcut'

type Props = { enabled: boolean; selection?: boolean; disabled?: boolean }
export function QuickSelectionSettings({ enabled, selection, disabled }: Props) {
  const { pending, error, change } = useShortcutSettings()
  if (!isTauri()) return null
  const mac = /Mac/.test(navigator.platform)
  return (
    <>
      <label className="row pref-row">
        <input
          type="checkbox"
          checked={enabled}
          disabled={disabled || pending}
          onChange={() => void change(!enabled, false)}
        />
        快速摘录系统快捷键
      </label>
      {enabled && (
        <div className="field-group">
          <label className="row pref-row">
            <input
              type="checkbox"
              aria-describedby={selection ? 'quick-selection-help' : undefined}
              checked={!!selection}
              disabled={disabled || pending}
              onChange={() => void change(true, !selection)}
            />
            按快捷键时带入其他应用的只读选区
          </label>
          {selection && (
            <p className="hint" id="quick-selection-help">
              {mac && '需在系统设置中允许 Vell 使用辅助功能。'}无法读取时可手动粘贴。
            </p>
          )}
        </div>
      )}
      {error && <div role="alert">{error}</div>}
    </>
  )
}
