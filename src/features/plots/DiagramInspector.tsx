import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  Bold,
  Ellipsis,
  Group,
  FolderUp,
  Maximize,
  Minus,
  Plus,
  Ungroup,
} from 'lucide-react'
import type { MenuAnchor } from '../../shared/ContextMenu'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import {
  framedShape,
  hasCaption,
  patchNode,
  patchEdge,
  ports,
  shapes,
  tones,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  type Tone,
} from './diagram'
import { CanvasSize } from './CanvasSize'
import type { Transform } from './diagramTransforms'

const colors: Record<Tone, string> = {
  blue: '蓝',
  teal: '青绿',
  amber: '琥珀',
  coral: '珊瑚',
  violet: '紫',
  slate: '灰',
  ink: '黑白',
}
function Colors({ value, choose }: { value: Tone; choose: (c: Tone) => void }) {
  return (
    <div className="diagram-colors row" role="group" aria-label="元素颜色">
      {(Object.keys(tones) as Tone[]).map((tone) => (
        <ToolbarIcon
          key={tone}
          label={colors[tone]}
          aria-pressed={tone === value}
          onClick={() => choose(tone)}
        >
          <span style={{ background: tones[tone][1] }} />
        </ToolbarIcon>
      ))}
    </div>
  )
}

type Props = {
  diagram: Diagram
  ids: string[]
  selectParent: (id: string) => void
  save: (d: Diagram) => void
  zoom: number
  scale: (value: number) => void
  fit: () => void
  transform: (action: Transform) => void
  openMenu: (anchor?: MenuAnchor) => void
  menuOpen: boolean
  hint: string
  drawing: boolean
  penColor: Tone
  setColor: (c: Tone) => void
}

export function DiagramInspector({
  diagram: d,
  ids,
  selectParent,
  save,
  zoom,
  scale,
  fit,
  transform,
  openMenu,
  menuOpen,
  hint,
  drawing,
  penColor,
  setColor,
}: Props) {
  const selected = d.nodes.filter((n) => ids.includes(n.id))
  const edge = !selected.length ? d.edges.find((e) => ids.includes(e.id)) : undefined
  const first = selected[0]
  const node = ids.length === 1 ? first : undefined
  function nodes(patch: Partial<DiagramNode>) {
    save({ ...d, nodes: d.nodes.map((n) => (ids.includes(n.id) ? patchNode(n, patch) : n)) })
  }
  function link(patch: Partial<DiagramEdge>) {
    save({ ...d, edges: d.edges.map((e) => (ids.includes(e.id) ? patchEdge(e, patch) : e)) })
  }
  const parent = node?.parentId && d.nodes.find((n) => n.id === node.parentId)
  const grouped = selected.some((n) => n.groupId)
  const base = edge ?? first
  const framed = first && framedShape(first.shape)
  return (
    <div className="diagram-inspector">
      <div className="row wrap diagram-properties" role="group" aria-label="选区属性">
        {!base || hint ? (
          <>
            <span className="hint" role="status">
              {hint ||
                (d.nodes.length ? '双击编辑文字，拖动端点连线' : '从工具栏选择元素，在画布上单击或拖动')}
            </span>
            {drawing && <Colors value={penColor} choose={setColor} />}
          </>
        ) : (
          <>
            <span className="muted">
              {ids.length > 1
                ? '已选 ' + ids.length + ' 项'
                : node?.graphic?.samples
                  ? '图表'
                  : node
                    ? shapes[node.shape]
                    : '连线'}
            </span>
            {parent && (
              <ToolbarIcon
                label="选中上级分组"
                title={'选中上级分组 · ' + parent.section}
                onClick={() => selectParent(parent.id)}
              >
                <FolderUp />
              </ToolbarIcon>
            )}
            {node && hasCaption(node.shape) && (
              <>
                <select
                  aria-label="字号"
                  value={node.size}
                  onChange={(e) => nodes({ size: Number(e.target.value) })}
                >
                  {!Number.isInteger(node.size) && (
                    <option value={node.size}>{Number(node.size.toFixed(1))}</option>
                  )}
                  {Array.from({ length: node.graphic ? 64 : 55 }, (_, i) => (
                    <option key={i}>{(node.graphic ? 1 : 10) + i}</option>
                  ))}
                </select>
                <ToolbarIcon
                  label="加粗"
                  aria-pressed={node.bold}
                  className={node.bold ? 'on' : ''}
                  onClick={() => nodes({ bold: !node.bold })}
                >
                  <Bold />
                </ToolbarIcon>
              </>
            )}
            {edge && (
              <>
                <select
                  aria-label="连线路径"
                  value={edge.route}
                  onChange={(e) => link({ route: e.target.value as DiagramEdge['route'] })}
                >
                  <option value="straight">直线</option>
                  <option value="elbow">折线</option>
                  <option value="curve">曲线</option>
                </select>
                <select
                  aria-label="箭头"
                  value={edge.arrow}
                  onChange={(e) => link({ arrow: e.target.value as DiagramEdge['arrow'] })}
                >
                  <option value="end">单向</option>
                  <option value="both">双向</option>
                  <option value="none">无箭头</option>
                </select>
                {(['start', 'end'] as const).map(
                  (key, i) =>
                    (i ? edge.to : edge.from) && (
                      <label key={key}>
                        {i ? '终点' : '起点'}
                        <select
                          aria-label={i ? '终点位置' : '起点位置'}
                          value={edge[key]}
                          onChange={(e) => link({ [key]: e.target.value })}
                        >
                          {Object.entries(ports).map(([v, label]) => (
                            <option key={v} value={v}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ),
                )}
              </>
            )}
            {(edge || framed) && (
              <label className="row">
                <input
                  type="checkbox"
                  checked={base.dashed}
                  onChange={() => (edge ? link({ dashed: !base.dashed }) : nodes({ dashed: !base.dashed }))}
                />
                虚线
              </label>
            )}
            {selected.length > 1 &&
              (
                [
                  ['左右居中', AlignCenterVertical, 'centerX', false],
                  ['上下居中', AlignCenterHorizontal, 'centerY', false],
                  ['水平等距', AlignHorizontalSpaceAround, 'spaceX', true],
                  ['垂直等距', AlignVerticalSpaceAround, 'spaceY', true],
                ] as const
              ).map(([label, Icon, action, distribute]) => (
                <ToolbarIcon
                  label={label}
                  key={label}
                  disabled={distribute && selected.length < 3}
                  onClick={() => transform(action)}
                >
                  <Icon />
                </ToolbarIcon>
              ))}
            {node?.shape !== 'image' && (
              <Colors value={base.color} choose={(color) => (edge ? link({ color }) : nodes({ color }))} />
            )}
            <div className="row diagram-selection-actions">
              {(selected.length > 1 || grouped) && (
                <ToolbarIcon
                  label={grouped ? '取消组合' : '组合元素'}
                  onClick={() => transform(grouped ? 'ungroup' : 'group')}
                >
                  {grouped ? <Ungroup /> : <Group />}
                </ToolbarIcon>
              )}
              <ToolbarIcon
                label="更多元素操作"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={({ currentTarget: row }) => {
                  if (menuOpen) return openMenu()
                  const rect = row.getBoundingClientRect()
                  openMenu({ id: ids[0], row, x: rect.left, y: rect.bottom + 4, dropdown: true })
                }}
              >
                <Ellipsis />
              </ToolbarIcon>
            </div>
          </>
        )}
      </div>
      <div className="row wrap diagram-sheet-options" role="group" aria-label="画布设置">
        <span className="muted">画布</span>
        <div className="row" role="group" aria-label="线条与字体">
          <select
            aria-label="画布风格"
            value={d.sketch ? 'sketch' : 'regular'}
            onChange={(e) => save({ ...d, sketch: e.target.value === 'sketch' })}
          >
            <option value="regular">规整线条</option>
            <option value="sketch">手绘线条</option>
          </select>
          <select
            aria-label="画布字体"
            value={d.font}
            onChange={(e) => save({ ...d, font: e.target.value === 'sans' ? 'sans' : 'serif' })}
          >
            <option value="sans">无衬线</option>
            <option value="serif">衬线</option>
          </select>
        </div>
        <div className="vr" />
        <div className="row" role="group" aria-label="尺寸与图宽">
          <CanvasSize diagram={d} save={save} />
          <select
            aria-label="图宽"
            value={d.width}
            onChange={(e) => save({ ...d, width: e.target.value === '85' ? 85 : 180 })}
          >
            <option value={85}>单栏 · 85 mm</option>
            <option value={180}>双栏 · 180 mm</option>
          </select>
        </div>
        <div className="row diagram-zoom" role="group" aria-label="画布缩放">
          <ToolbarIcon label="缩小画布" disabled={zoom <= 25} onClick={() => scale(zoom - 25)}>
            <Minus />
          </ToolbarIcon>
          <ToolbarIcon className="zoom-value" label="重置画布缩放" onClick={() => scale(100)}>
            {zoom}%
          </ToolbarIcon>
          <ToolbarIcon label="放大画布" disabled={zoom >= 500} onClick={() => scale(zoom + 25)}>
            <Plus />
          </ToolbarIcon>
          <ToolbarIcon label="适应画布" onClick={fit}>
            <Maximize />
          </ToolbarIcon>
        </div>
      </div>
    </div>
  )
}
