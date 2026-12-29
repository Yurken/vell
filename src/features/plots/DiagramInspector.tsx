import type { Ref } from 'react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  Bold,
  BringToFront,
  Copy,
  SendToBack,
  Trash2,
} from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import {
  arrangeNodes,
  ports,
  shapes,
  tones,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  type Tone,
} from './diagram'
import { maxLabel } from './options'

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
  save: (d: Diagram) => void
  text: Ref<HTMLTextAreaElement>
  remove: () => void
  duplicate: () => void
  hint: string
  drawing: boolean
  penColor: Tone
  setColor: (c: Tone) => void
}

export function DiagramInspector({
  diagram: d,
  ids,
  save,
  text,
  remove,
  duplicate,
  hint,
  drawing,
  penColor,
  setColor,
}: Props) {
  const edge = d.edges.find((e) => ids.includes(e.id))
  const selected = d.nodes.filter((n) => ids.includes(n.id))
  const first = selected[0]
  const node = selected.length === 1 ? first : undefined
  const item = edge ?? node
  function nodes(patch: Partial<DiagramNode>) {
    save({ ...d, nodes: d.nodes.map((n) => (ids.includes(n.id) ? { ...n, ...patch } : n)) })
  }
  function link(patch: Partial<DiagramEdge>) {
    save({ ...d, edges: d.edges.map((e) => (e.id === edge?.id ? { ...e, ...patch } : e)) })
  }
  function layer(top: boolean) {
    const rest = d.nodes.filter((n) => !ids.includes(n.id))
    save({ ...d, nodes: top ? [...rest, ...selected] : [...selected, ...rest] })
  }
  const base = edge ?? first
  const framed = first && ['box', 'group', 'ellipse', 'diamond'].includes(first.shape)
  return (
    <div className="diagram-inspector">
      <div className="row wrap diagram-sheet-options">
        <input
          className="fill"
          aria-label="画布名称"
          maxLength={maxLabel}
          value={d.name}
          placeholder="未命名画布"
          onChange={(e) => save({ ...d, name: e.target.value })}
          onBlur={() => {
            if (!d.name.trim()) save({ ...d, name: '未命名画布' })
          }}
        />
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
        <select
          aria-label="画布高度"
          value={d.height}
          onChange={(e) => save({ ...d, height: Number(e.target.value) })}
        >
          {[...new Set([350, 450, 500, 600, 700, 800, d.height])]
            .sort((a, b) => a - b)
            .map((h) => (
              <option key={h} value={h} disabled={d.nodes.some((n) => n.y + n.h > h)}>
                1000 × {h}
              </option>
            ))}
        </select>
        <select
          aria-label="图宽"
          value={d.width}
          onChange={(e) => save({ ...d, width: e.target.value === '85' ? 85 : 180 })}
        >
          <option value={85}>单栏 · 85 mm</option>
          <option value={180}>双栏 · 180 mm</option>
        </select>
      </div>
      <div className="row wrap diagram-properties">
        {!base || hint ? (
          <>
            <span className="muted" role="status">
              {hint ||
                (d.nodes.length ? '双击编辑文字，拖动端点连线' : '从工具栏选择元素，在画布上单击或拖动')}
            </span>
            {drawing && <Colors value={penColor} choose={setColor} />}
          </>
        ) : (
          <>
            <span className="muted">
              {edge ? '连线' : node ? shapes[node.shape] : '已选 ' + selected.length + ' 项'}
            </span>
            {item && (edge || (node && (framed || node.shape === 'text'))) && (
              <textarea
                ref={text}
                rows={1}
                className="field"
                aria-label={edge ? '连线标注' : '元素文字'}
                placeholder={edge ? '标注' : '文字'}
                maxLength={edge ? 80 : 500}
                value={item.label}
                onChange={(e) =>
                  edge
                    ? link({ label: e.target.value.replaceAll('\n', ' ') })
                    : nodes({ label: e.target.value })
                }
              />
            )}
            {node && (framed || node.shape === 'text') && (
              <>
                <select
                  aria-label="字号"
                  value={node.size}
                  onChange={(e) => nodes({ size: Number(e.target.value) })}
                >
                  {Array.from({ length: 55 }, (_, i) => (
                    <option key={i}>{10 + i}</option>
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
                {(['start', 'end'] as const).map((key, i) => (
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
                ))}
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
                  ['左右居中', AlignCenterVertical, 'x', false],
                  ['上下居中', AlignCenterHorizontal, 'y', false],
                  ['水平等距', AlignHorizontalSpaceAround, 'x', true],
                  ['垂直等距', AlignVerticalSpaceAround, 'y', true],
                ] as const
              ).map(([label, Icon, axis, distribute]) => (
                <ToolbarIcon
                  label={label}
                  key={label}
                  disabled={distribute && selected.length < 3}
                  onClick={() => save({ ...d, nodes: arrangeNodes(d, ids, axis, distribute) })}
                >
                  <Icon />
                </ToolbarIcon>
              ))}
            {node?.shape !== 'image' && (
              <Colors value={base.color} choose={(color) => (edge ? link({ color }) : nodes({ color }))} />
            )}
            <div className="fill" />
            {!!selected.length && (
              <>
                <ToolbarIcon label="置于底层" onClick={() => layer(false)}>
                  <SendToBack />
                </ToolbarIcon>
                <ToolbarIcon label="置于顶层" onClick={() => layer(true)}>
                  <BringToFront />
                </ToolbarIcon>
                <ToolbarIcon label="复制元素" onClick={duplicate}>
                  <Copy />
                </ToolbarIcon>
              </>
            )}
            <ToolbarIcon label="删除所选" onClick={remove}>
              <Trash2 />
            </ToolbarIcon>
          </>
        )}
      </div>
    </div>
  )
}
