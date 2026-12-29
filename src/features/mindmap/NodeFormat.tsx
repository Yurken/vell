import { useLayoutEffect, useRef } from 'react'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CircleSlash,
  Italic,
  Pipette,
  RotateCcw,
  Strikethrough,
  Underline,
} from 'lucide-react'
import type { MindNode } from '../../shared/model'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { borders, cases, effects, fonts, shapes, type NodeFormatting } from './format'
import { change } from './options'
import './format.css'

const fills = ['#fce0d7', '#fce9b1', '#cbe9dd', '#d8e6fd', '#e9ddf8']
const inks = ['#202632', '#ffffff', '#bd4944', '#257a63', '#355eb8', '#8253af']
const weights = { 400: '常规', 500: '中等', 600: '半粗', 700: '粗体', 800: '特粗' }
const alignments = [
  ['left', '左对齐', AlignLeft],
  ['center', '居中对齐', AlignCenter],
  ['right', '右对齐', AlignRight],
  ['justify', '两端对齐', AlignJustify],
] as const

function ColorRow({
  label,
  value,
  fill,
  change,
}: {
  label: string
  value?: string
  fill?: boolean
  change: (color?: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const palette = fill ? fills : inks
  const selected = value?.toLowerCase()
  const custom = selected && selected !== 'none' && !palette.includes(selected)
  // React's onChange also fires on every drag in the system colour picker.
  useLayoutEffect(() => {
    const field = input.current!
    const commit = () => change(field.value)
    field.addEventListener('change', commit)
    return () => field.removeEventListener('change', commit)
  }, [change])
  return (
    <div className="mm-f-row" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="mm-f-colors">
        {fill && (
          <ToolbarIcon
            label="无填充"
            aria-pressed={selected === 'none'}
            onClick={() => change(selected === 'none' ? undefined : 'none')}
          >
            <CircleSlash />
          </ToolbarIcon>
        )}
        {palette.map((color) => (
          <ToolbarIcon
            key={color}
            label={label + ' ' + color}
            aria-pressed={selected === color}
            onClick={() => change(selected === color ? undefined : color)}
          >
            <span style={{ backgroundColor: color }} />
          </ToolbarIcon>
        ))}
        <label className="mm-f-picker">
          {custom ? <span style={{ backgroundColor: selected }} /> : <Pipette aria-hidden />}
          <input
            key={value}
            ref={input}
            type="color"
            aria-label={'自定义' + label}
            defaultValue={selected && selected !== 'none' ? selected : palette[0]}
          />
        </label>
        <ToolbarIcon label={'重置' + label} disabled={!value} onClick={() => change()}>
          <RotateCcw />
        </ToolbarIcon>
      </div>
    </div>
  )
}

function Pixels({
  label,
  value,
  min,
  max,
  change,
}: {
  label: string
  value?: number
  min: number
  max: number
  change: (value?: number) => void
}) {
  return (
    <label className="mm-f-number">
      <input
        key={value}
        type="number"
        aria-label={label}
        defaultValue={value}
        placeholder={label === '边框宽度' ? '线宽' : label}
        min={min}
        max={max}
        onBlur={({ currentTarget: field }) => {
          const next = field.value ? Math.min(max, Math.max(min, Math.round(field.valueAsNumber))) : undefined
          if (next !== value) change(next)
          field.value = String(next ?? '')
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') {
            event.stopPropagation()
            event.currentTarget.value = String(value ?? '')
          } else if (event.key !== 'Enter') return
          event.preventDefault()
          event.currentTarget.blur()
        }}
      />
      px
    </label>
  )
}

type Props = { node: MindNode; onChange: (format: NodeFormatting | undefined) => void }

export function NodeFormat({ node, onChange }: Props) {
  const f = node.format ?? {}
  function update(patch: NodeFormatting) {
    const keys = Object.keys(patch) as (keyof NodeFormatting)[]
    if (keys.some((key) => f[key] !== patch[key])) onChange(change(node.format, patch))
  }
  function choose(
    key: 'font' | 'fontWeight' | 'effect' | 'transform' | 'border',
    label: string,
    items: Record<string, string>,
  ) {
    return (
      <select
        aria-label={label}
        value={f[key] ?? ''}
        onChange={(e) => {
          const value = e.target.value
          if (key === 'border' && !value)
            update({ border: undefined, borderWidth: undefined, borderColor: undefined })
          else if (key === 'border' && value === 'double' && f.borderWidth && f.borderWidth < 3)
            update({ border: 'double', borderWidth: 3 })
          else update({ [key]: (key === 'fontWeight' ? Number(value) : value) || undefined })
        }}
      >
        <option value="">默认</option>
        {Object.entries(items).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    )
  }
  return (
    <div className="mm-format">
      <section aria-label="节点外观">
        <div className="mm-f-heading">
          外观
          <button
            type="button"
            aria-label="重置节点样式"
            disabled={!node.format}
            onClick={() => onChange(undefined)}
          >
            <RotateCcw aria-hidden />
            重置样式
          </button>
        </div>
        <div className="mm-f-row" role="group" aria-label="节点形状">
          <span>形状</span>
          <div className="mm-f-icons">
            {(Object.keys(shapes) as (keyof typeof shapes)[]).map((shape) => (
              <ToolbarIcon
                key={shape}
                label={shapes[shape]}
                aria-pressed={f.shape === shape}
                onClick={() => update({ shape: f.shape === shape ? undefined : shape })}
              >
                <span className={'mm-f-shape ' + shape} />
              </ToolbarIcon>
            ))}
          </div>
        </div>
        <ColorRow label="填充" fill value={f.fill} change={(fill) => update({ fill })} />
        <div className="mm-f-row">
          <span>边框</span>
          {choose('border', '边框样式', borders)}
          <Pixels
            label="边框宽度"
            min={f.border === 'double' ? 3 : 1}
            max={8}
            value={f.borderWidth}
            change={(borderWidth) =>
              update({ borderWidth, border: borderWidth && f.border === 'none' ? 'solid' : f.border })
            }
          />
        </div>
        <ColorRow
          label="边框色"
          value={f.borderColor}
          change={(borderColor) =>
            update({ borderColor, border: borderColor && f.border === 'none' ? 'solid' : f.border })
          }
        />
        <div className="mm-f-row">
          <span>效果</span>
          {choose('effect', '节点效果', effects)}
        </div>
        <div className="mm-f-row">
          <span>宽度</span>
          <select
            aria-label="节点宽度"
            value={f.width ? 'fixed' : 'auto'}
            onChange={(e) => update({ width: e.target.value === 'fixed' ? 180 : undefined })}
          >
            <option value="auto">自适应</option>
            <option value="fixed">固定宽度</option>
          </select>
          {f.width && (
            <Pixels
              label="固定宽度"
              min={96}
              max={720}
              value={f.width}
              change={(width) => update({ width })}
            />
          )}
        </div>
      </section>
      <section aria-label="节点文字样式">
        <div className="mm-f-heading">文字</div>
        <div className="mm-f-row">
          <span>字体</span>
          {choose('font', '字体', fonts)}
          <Pixels
            label="字号"
            min={10}
            max={72}
            value={f.fontSize}
            change={(fontSize) => update({ fontSize })}
          />
        </div>
        <div className="mm-f-row">
          <span>字重</span>
          {choose('fontWeight', '字重', weights)}
        </div>
        <div className="mm-f-icons" role="group" aria-label="文字修饰">
          <ToolbarIcon
            label="加粗"
            aria-pressed={(f.fontWeight ?? 0) >= 700}
            onClick={() => update({ fontWeight: (f.fontWeight ?? 0) >= 700 ? undefined : 700 })}
          >
            <Bold />
          </ToolbarIcon>
          <ToolbarIcon
            label="斜体"
            aria-pressed={!!f.italic}
            onClick={() => update({ italic: !f.italic || undefined })}
          >
            <Italic />
          </ToolbarIcon>
          <ToolbarIcon
            label="下划线"
            aria-pressed={!!f.underline}
            onClick={() => update({ underline: !f.underline || undefined })}
          >
            <Underline />
          </ToolbarIcon>
          <ToolbarIcon
            label="删除线"
            aria-pressed={!!f.strike}
            onClick={() => update({ strike: !f.strike || undefined })}
          >
            <Strikethrough />
          </ToolbarIcon>
        </div>
        <ColorRow label="文字色" value={f.color} change={(color) => update({ color })} />
        <div className="mm-f-row">
          <span>大小写</span>
          {choose('transform', '字母大小写', cases)}
        </div>
        <div className="mm-f-row" role="group" aria-label="文字对齐">
          <span>对齐</span>
          <div className="mm-f-icons">
            {alignments.map(([align, label, Icon]) => (
              <ToolbarIcon
                key={align}
                label={label}
                aria-pressed={f.align === align}
                onClick={() => update({ align: f.align === align ? undefined : align })}
              >
                <Icon />
              </ToolbarIcon>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
