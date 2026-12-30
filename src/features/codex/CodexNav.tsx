import { useState } from 'react'
import {
  Ellipsis,
  Maximize,
  Minimize,
  PanelRightClose,
  PanelsTopLeft,
  SquareArrowOutUpRight,
  X,
} from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { ContextMenu, type MenuAnchor } from '../../shared/ContextMenu'
import { panelLabels } from '../assistant/panelTabs'
import type { Assistant } from '../assistant/useAssistant'
import { dragRegion } from '../workspace/useWindowChrome'
import { resizePanel, useRightAssistant } from './session'

export function CodexNav({
  assistant: a,
  detached,
  close,
  toggleWindow,
}: {
  assistant: Assistant
  detached: boolean
  close: () => void
  toggleWindow: () => void
}) {
  const { wide } = useRightAssistant()
  const [anchor, setAnchor] = useState<MenuAnchor>()
  const drag = detached ? {} : dragRegion
  return (
    <nav className="panel-tabs cx-nav" aria-label="右栏功能" {...drag}>
      <span className="cx-tab" {...drag}>
        Codex
      </span>
      <ToolbarIcon
        label="更多右栏功能"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        onClick={(e) => {
          const row = e.currentTarget
          const rect = row.getBoundingClientRect()
          setAnchor({ row, x: rect.left, y: rect.bottom, id: 'codex' })
        }}
      >
        <Ellipsis />
      </ToolbarIcon>
      {anchor && (
        <ContextMenu
          anchor={anchor}
          label="右栏功能"
          close={() => setAnchor(undefined)}
          items={[
            ...a.tabs
              .filter((t) => t !== 'assist')
              .map((t) => ({ label: panelLabels[t], icon: PanelsTopLeft, onSelect: () => a.setMode(t) })),
            'separator',
            {
              label: detached ? '收回右栏' : '独立窗口',
              icon: detached ? PanelRightClose : SquareArrowOutUpRight,
              onSelect: toggleWindow,
            },
          ]}
        />
      )}
      <div className="fill" {...drag} />
      {!detached && (
        <ToolbarIcon
          className="codex-expand"
          label={wide ? '还原右栏宽度' : '加宽右栏'}
          onClick={resizePanel}
        >
          {wide ? <Minimize /> : <Maximize />}
        </ToolbarIcon>
      )}
      <ToolbarIcon label={detached ? '收回右栏' : '关闭 Codex 右栏'} onClick={close}>
        {detached ? <PanelRightClose /> : <X />}
      </ToolbarIcon>
    </nav>
  )
}
