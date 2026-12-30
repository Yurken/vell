import { ChevronDown, type LucideIcon } from 'lucide-react'
import { useCallback, useState, type ComponentProps } from 'react'
import { ContextMenu, type MenuAnchor } from '../../shared/ContextMenu'
import { ToolbarText } from '../../shared/ToolbarButton'

type Props = {
  label: string
  name?: string
  icon?: LucideIcon
  active?: boolean
  items: ComponentProps<typeof ContextMenu>['items']
}

export function PlotMenu({ label, name = label, icon: Icon, active, items }: Props) {
  const [anchor, setAnchor] = useState<MenuAnchor>()
  const close = useCallback(() => setAnchor(undefined), [])
  function open(row: HTMLButtonElement) {
    const { left, bottom } = row.getBoundingClientRect()
    setAnchor({ id: name, row, x: left, y: bottom + 4, dropdown: true })
  }
  return (
    <>
      <ToolbarText
        type="button"
        className={'plot-menu-trigger' + (active ? ' on' : '')}
        title={name}
        aria-label={name}
        aria-expanded={!!anchor}
        aria-haspopup="menu"
        onClick={(e) => (anchor ? close() : open(e.currentTarget))}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown') return
          e.preventDefault()
          open(e.currentTarget)
        }}
      >
        {Icon && <Icon aria-hidden />}
        <span>{label}</span>
        <ChevronDown className="plot-caret" aria-hidden />
      </ToolbarText>
      {anchor && <ContextMenu anchor={anchor} label={name} items={items} close={close} />}
    </>
  )
}
