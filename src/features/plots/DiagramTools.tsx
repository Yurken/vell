import {
  CirclePlus,
  Diamond,
  Eraser,
  Frame,
  Grid2X2,
  Grid3X3,
  Hand,
  ImagePlus,
  Layers,
  Lock,
  LockOpen,
  Magnet,
  MousePointer2,
  MoveUpRight,
  Network,
  PenLine,
  RectangleHorizontal,
  ScatterChart,
  Slash,
  Type,
  Ungroup,
} from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { PlotMenu } from './PlotMenu'

const navigation = [
  ['select', '选择', MousePointer2, 'v1'],
  ['hand', '平移', Hand, 'h'],
] as const
const shapes = [
  ['box', '模块', RectangleHorizontal, 'r2'],
  ['diamond', '判断', Diamond, 'd3'],
  ['ellipse', '运算符', CirclePlus, 'o4'],
  ['group', '分组框', Frame, 'f'],
] as const
const lines = [
  ['connect', '连线', MoveUpRight, 'a5'],
  ['line', '线段', Slash, 'l6'],
] as const
const symbols = [
  ['stack', '特征图', Layers, ''],
  ['layers', '网络层', Network, ''],
  ['matrix', '矩阵', Grid3X3, ''],
  ['dots', '类别重叠', ScatterChart, ''],
  ['clusters', '类别分离', Ungroup, ''],
] as const
const text = ['text', '文字', Type, 't8'] as const
const freehand = [
  ['pen', '画笔', PenLine, 'p7'],
  ['erase', '橡皮擦', Eraser, 'e0'],
] as const

const tools = [...navigation, ...shapes, ...lines, ...symbols, text, ...freehand]
type Item = (typeof tools)[number]
export type Tool = Item[0]
export const toolKey = (key: string) =>
  key.length === 1 ? tools.find((item) => item[3].includes(key.toLowerCase()))?.[0] : undefined

type Props = {
  tool: Tool
  choose: (tool: Tool) => void
  locked: boolean
  lock: () => void
  snapping: boolean
  snap: () => void
  grid: boolean
  toggleGrid: () => void
  picture: () => void
}

export function DiagramTools({
  tool,
  choose,
  locked,
  lock,
  snapping,
  snap,
  grid,
  toggleGrid,
  picture,
}: Props) {
  function icon([key, label, Icon, keys]: Item) {
    return (
      <ToolbarIcon
        key={key}
        label={label}
        aria-keyshortcuts={keys ? keys.toUpperCase().split('').join(' ') : undefined}
        aria-pressed={key === tool}
        onClick={() => choose(key === tool ? 'select' : key)}
      >
        <Icon />
      </ToolbarIcon>
    )
  }
  function options(items: readonly Item[]) {
    return items.map(([key, label, icon]) => ({
      label,
      icon,
      checked: key === tool,
      onSelect: () => choose(key),
    }))
  }
  function split(label: string, name: string, items: readonly Item[]) {
    const active = items.find(([key]) => key === tool)
    return (
      <div className="row diagram-split" role="group" aria-label={label}>
        {icon(active ?? items[0])}
        <PlotMenu label={label} name={name} active={!!active} items={options(items)} />
      </div>
    )
  }
  const symbol = symbols.find(([key]) => key === tool)
  return (
    <div className="diagram-tools row" role="group" aria-label="画布工具">
      <div className="row" role="group" aria-label="选择与平移">
        {navigation.map(icon)}
      </div>
      <div className="vr" />
      <div className="row diagram-objects" role="group" aria-label="图形与连线">
        {split('形状', '形状', shapes)}
        {split('连线', '连线类型', lines)}
        <PlotMenu label="科研图形" icon={symbol?.[2] ?? Network} active={!!symbol} items={options(symbols)} />
      </div>
      <div className="vr" />
      <div className="row" role="group" aria-label="文字与图片">
        {icon(text)}
        <ToolbarIcon label="插入图片" aria-keyshortcuts="9" onClick={picture}>
          <ImagePlus />
        </ToolbarIcon>
      </div>
      <div className="row" role="group" aria-label="自由绘制">
        {freehand.map(icon)}
      </div>
      <div className="row diagram-aids" role="group" aria-label="绘图辅助">
        <ToolbarIcon label="连续绘制" aria-pressed={locked} aria-keyshortcuts="Q" onClick={lock}>
          {locked ? <Lock /> : <LockOpen />}
        </ToolbarIcon>
        <ToolbarIcon label="吸附对齐" aria-pressed={snapping} onClick={snap}>
          <Magnet />
        </ToolbarIcon>
        <ToolbarIcon label="网格吸附" aria-pressed={grid} onClick={toggleGrid}>
          <Grid2X2 />
        </ToolbarIcon>
      </div>
    </div>
  )
}
