import type { LucideIcon } from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'

export function Tool({
  icon: Icon,
  label,
  disabled,
  action,
}: {
  icon: LucideIcon
  label: string
  disabled?: boolean
  action: () => void
}) {
  return (
    <ToolbarIcon
      label={label}
      disabled={disabled}
      onClick={action}
      onMouseDown={(event) => event.preventDefault()}
    >
      <Icon size={16} strokeWidth={1.7} aria-hidden />
    </ToolbarIcon>
  )
}
