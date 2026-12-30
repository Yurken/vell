import {
  ArrowDown,
  ArrowUp,
  BringToFront,
  Copy,
  Group,
  MoveUpRight,
  PenLine,
  SendToBack,
  Trash2,
  Ungroup,
  ZoomIn,
} from 'lucide-react'
import { ContextMenu, type MenuAnchor } from '../../shared/ContextMenu'
import { hasCaption, type DiagramNode } from './diagram'
import { reorderLayers, type Transform } from './diagramTransforms'

type Props = {
  anchor: MenuAnchor
  close: () => void
  nodes: DiagramNode[]
  selected: DiagramNode[]
  count: number
  edit: () => void
  connect: () => void
  duplicate: () => void
  transform: (action: Transform) => void
  zoom: () => void
  remove: () => void
}

export function DiagramMenu({
  anchor,
  close,
  nodes,
  selected,
  count,
  edit,
  connect,
  duplicate,
  transform,
  zoom,
  remove,
}: Props) {
  const single = count === 1
  const node = single ? selected[0] : undefined
  const shapes = selected.length > 0
  const grouped = selected.some((n) => n.groupId)
  const canRaise = shapes && reorderLayers(nodes, selected, 'forward') !== nodes
  const canLower = shapes && reorderLayers(nodes, selected, 'backward') !== nodes
  function layer(action: Transform, label: string, icon: typeof ArrowUp, enabled: boolean) {
    return shapes && { label, icon, disabled: !enabled, onSelect: () => transform(action) }
  }
  return (
    <ContextMenu
      anchor={anchor}
      label={shapes ? '元素操作' : '连线操作'}
      close={close}
      items={[
        single &&
          (!node || hasCaption(node.shape)) && {
            label: node ? '编辑文字' : '编辑标注',
            icon: PenLine,
            onSelect: edit,
          },
        node &&
          node.shape !== 'group' &&
          node.shape !== 'pen' && {
            label: '从此处连线',
            icon: MoveUpRight,
            onSelect: connect,
          },
        { label: '复制元素', icon: Copy, onSelect: duplicate },
        (grouped || selected.length > 1) && {
          label: grouped ? '取消组合' : '组合元素',
          icon: grouped ? Ungroup : Group,
          onSelect: () => transform(grouped ? 'ungroup' : 'group'),
        },
        shapes && { label: '缩放到所选', icon: ZoomIn, onSelect: zoom },
        shapes && 'separator',
        layer('front', '置于顶层', BringToFront, canRaise),
        layer('forward', '上移一层', ArrowUp, canRaise),
        layer('backward', '下移一层', ArrowDown, canLower),
        layer('back', '置于底层', SendToBack, canLower),
        'separator',
        { label: '删除所选', icon: Trash2, danger: true, onSelect: remove },
      ]}
    />
  )
}
