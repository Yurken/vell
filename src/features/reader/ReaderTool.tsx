import type { LucideIcon } from 'lucide-react'
import { IconButton } from '../../shared/ui'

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
    <IconButton
      label={label}
      disabled={disabled}
      onClick={action}
      onMouseDown={(event) => event.preventDefault()}
      type="button"
    >
      <Icon size={16} strokeWidth={1.7} aria-hidden />
    </IconButton>
  )
}
