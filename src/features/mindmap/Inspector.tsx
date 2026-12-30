import { useLayoutEffect, useRef, useState } from 'react'
import { Frame, GitMerge, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react'
import type { MindMap, MindNode, Project } from '../../shared/model'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { useLatest } from '../../shared/useLatest'
import { appearanceOf, presets } from './styles'
import { palettes } from './colors'
import { shortTopic } from './references'
import {
  change,
  hex,
  type LineOptions,
  type BranchOptions,
  type SheetOptions,
  type SavedTheme,
} from './options'
import './inspector.css'

type Patch<T> = (patch: Partial<T>) => void
function Choice<T extends string>({
  title,
  choices,
  value,
  onChange,
  placeholder = '跟随风格',
}: {
  title: string
  choices: Record<T, string>
  value?: T
  onChange: (value: T | undefined) => void
  placeholder?: string
}) {
  return (
    <label className="mm-field">
      <span>{title}</span>
      <select
        aria-label={title}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value ? (e.target.value as T) : undefined)}
      >
        <option value="">{placeholder}</option>
        {Object.entries<string>(choices).map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

function Swatch({ title, color, onPick }: { title: string; color: string; onPick: (value: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const pick = useLatest(onPick)
  useLayoutEffect(() => {
    const input = ref.current!
    input.value = hex(color) ? color : '#ffffff'
    const commit = () => pick.current(input.value)
    input.addEventListener('change', commit)
    return () => input.removeEventListener('change', commit)
  }, [color, pick])
  return <input ref={ref} type="color" aria-label={title} className="mm-swatch" />
}

function Switch({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <label className="mm-field">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

function Ink({ color, apply, title }: { color?: string; apply: (color?: string) => void; title: string }) {
  return (
    <div className="mm-field">
      <span>{title}</span>
      {color ? (
        <button className="mm-clear" onClick={() => apply()}>
          {color.toUpperCase()} <X />
        </button>
      ) : (
        <small>自动</small>
      )}
      <Swatch color={color ?? '#48678c'} title={title} onPick={apply} />
    </div>
  )
}

function Strokes({ value, patch }: { value: LineOptions; patch: Patch<LineOptions> }) {
  return (
    <>
      <Choice
        title="走线"
        value={value.line}
        choices={{ curve: '曲线', straight: '直线', round: '圆角折线', elbow: '直角折线' }}
        onChange={(line) => patch({ line })}
      />
      <Choice
        title="线型"
        value={value.dash}
        choices={{ solid: '实线', dashed: '虚线', dotted: '点线' }}
        onChange={(dash) => patch({ dash })}
      />
      <Choice
        title="末端"
        value={value.end}
        choices={{ plain: '无', arrow: '箭头', dot: '圆点', diamond: '菱形' }}
        onChange={(end) => patch({ end })}
      />
      <label className="mm-field">
        <span>线宽</span>
        <select
          aria-label="线宽"
          value={value.weight ?? ''}
          onChange={(e) => patch({ weight: Number(e.target.value) || undefined })}
        >
          <option value="">跟随风格</option>
          {[1, 1.5, 2, 3, 4, 5, 6, 8].map((n) => (
            <option key={n} value={n}>
              {n} px
            </option>
          ))}
        </select>
      </label>
    </>
  )
}

function Scheme({ value, base, patch }: { value: SheetOptions; base: string[]; patch: Patch<SheetOptions> }) {
  const palette = value.palette ?? base
  const [editing, setEditing] = useState(false)
  return (
    <>
      <div className="mm-palette-list" role="group" aria-label="分支配色">
        {[{ name: '原色', colors: base }, ...palettes].map(({ name, colors }) => (
          <button
            type="button"
            key={name}
            aria-pressed={palette.join() === colors.join()}
            onClick={() =>
              patch({ palette: name === '原色' ? undefined : colors, rainbow: undefined, color: undefined })
            }
          >
            <span>
              {colors.slice(0, 6).map((c, i) => (
                <i key={i} style={{ background: c }} />
              ))}
            </span>
            {name}
          </button>
        ))}
      </div>
      <div className="mm-field">
        <button className="link" aria-expanded={editing} onClick={() => setEditing(!editing)}>
          {editing ? '收起调色' : '自定色板'}
        </button>
        <label>
          多色分支{' '}
          <input
            type="checkbox"
            checked={value.rainbow !== false}
            onChange={(e) =>
              patch(e.target.checked ? { rainbow: undefined, color: undefined } : { rainbow: false })
            }
          />
        </label>
      </div>
      {editing && (
        <div className="mm-swatches">
          {palette.map((color, i) => (
            <Swatch
              key={i}
              color={color}
              title={'色板颜色 ' + (i + 1)}
              onPick={(newColor) => patch({ palette: palette.map((c, j) => (i === j ? newColor : c)) })}
            />
          ))}
          <ToolbarIcon
            label="添加颜色"
            disabled={palette.length >= 12}
            onClick={() => patch({ palette: [...palette, '#5472ba'] })}
          >
            <Plus />
          </ToolbarIcon>
          <ToolbarIcon
            label="移除最后一种颜色"
            disabled={palette.length <= 1}
            onClick={() => patch({ palette: palette.slice(0, -1) })}
          >
            <X />
          </ToolbarIcon>
        </div>
      )}
      {value.rainbow === false && (
        <Ink title="统一线色" color={value.color} apply={(color) => patch({ color })} />
      )}
    </>
  )
}

type SheetProps = {
  map: MindMap
  project: Project
  onChange: (options: SheetOptions | undefined) => void
  save: (theme: SavedTheme) => void
  remove: (theme: SavedTheme) => void
  apply: (theme: SavedTheme) => void
  addFloating: (region?: boolean) => void
}

export function SheetPanel({ map, project, onChange, save, remove, apply, addFloating }: SheetProps) {
  const current = appearanceOf(map)
  const preset = presets[current.style]
  const value = map.canvas ?? {}
  const patch: Patch<SheetOptions> = (p) => onChange(change(value, p))
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const saved = project.mindThemes ?? []
  const taken = saved.some((item) => item.name === name.trim())
  return (
    <div className="mm-tune scroller">
      <section>
        <div className="mm-tune-title">
          配色与纸面
          <ToolbarIcon label="重置画布设置" disabled={!map.canvas} onClick={() => onChange(undefined)}>
            <RotateCcw />
          </ToolbarIcon>
        </div>
        <Scheme value={value} base={preset.palette} patch={patch} />
        <Ink title="背景颜色" color={value.background} apply={(background) => patch({ background })} />
        <Choice
          title="纸面纹理"
          value={value.pattern}
          choices={{ none: '纯色', dots: '点阵', grid: '网格', ruled: '横纹' }}
          onChange={(pattern) => patch({ pattern })}
        />
        <Choice
          title="全图字体"
          value={value.font}
          choices={{ sans: '系统字体', serif: '衬线体', mono: '等宽体', hand: '手写体' }}
          onChange={(font) => patch({ font })}
        />
        <Choice
          title="中日韩字体"
          value={value.cjk}
          choices={{ sans: '现代黑体', song: '宋体', kai: '楷体', hei: '黑体' }}
          onChange={(cjk) => patch({ cjk })}
        />
      </section>
      <section>
        <div className="mm-tune-title">分支排列</div>
        {current.layout === 'side' && (
          <Choice
            title="两侧分布"
            value={value.order}
            placeholder="保留原位"
            choices={{ balanced: '自动平衡', clockwise: '顺时针', counter: '逆时针' }}
            onChange={(order) => patch({ order })}
          />
        )}
        <Switch label="紧凑间距" checked={!!value.compact} onChange={(compact) => patch({ compact })} />
        <Switch label="同级对齐" checked={!!value.align} onChange={(align) => patch({ align })} />
        <Switch
          label="展开节点备注"
          checked={!!value.showNotes}
          onChange={(showNotes) => patch({ showNotes })}
        />
        <Switch label="自由拖动主分支" checked={!!value.free} onChange={(free) => patch({ free })} />
        <Switch label="选中分支置顶" checked={!!value.lift} onChange={(lift) => patch({ lift })} />
        <div className="mm-field">
          <button type="button" className="mm-action" onClick={() => addFloating()}>
            <Plus />
            添加自由主题
          </button>
          <button type="button" className="mm-action" onClick={() => addFloating(true)}>
            <Frame />
            新建分区
          </button>
        </div>
      </section>
      <section>
        <div className="mm-tune-title">全图连线</div>
        <Strokes value={value} patch={patch} />
      </section>
      <section>
        <div className="mm-tune-title">项目风格</div>
        {saved.map((item) => (
          <div key={item.name} className="mm-field">
            <button className="mm-theme-name" onClick={() => apply(item)}>
              <span className="cut">{item.name}</span>
            </button>
            <ToolbarIcon label={'移除风格 ' + item.name} onClick={() => remove(item)}>
              <Trash2 />
            </ToolbarIcon>
          </div>
        ))}
        {naming ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim() || taken) return
              save({ name: name.trim(), ...current, ...(map.canvas && { canvas: map.canvas }) })
              setName('')
              setNaming(false)
            }}
          >
            <input
              className="field"
              aria-label="风格名称"
              aria-invalid={taken || undefined}
              aria-describedby={taken ? 'mm-style-name-error' : undefined}
              placeholder="风格名称"
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {taken && (
              <small className="red" id="mm-style-name-error" role="alert">
                该名称已使用
              </small>
            )}
            <div className="actions">
              <button type="button" className="ghost" onClick={() => setNaming(false)}>
                取消
              </button>
              <button className="btn primary" disabled={!name.trim() || taken}>
                保存
              </button>
            </div>
          </form>
        ) : (
          <button className="mm-action" onClick={() => setNaming(true)}>
            <Save />
            保存当前风格
          </button>
        )}
      </section>
    </div>
  )
}

type BranchProps = {
  map: MindMap
  node: MindNode
  onChange: (options: BranchOptions | undefined) => void
  jump: (id: string) => void
  insertParent: () => void
}
export function BranchPanel({ node, map, onChange, jump, insertParent }: BranchProps) {
  const value = node.branch ?? {}
  const patch: Patch<BranchOptions> = (p) => onChange(change(value, p))
  const [target, setTarget] = useState('')
  const [label, setLabel] = useState('')
  const ties = value.ties ?? []
  const candidates = map.nodes.filter((n) => n.id !== node.id && !ties.some((t) => t.target === n.id))
  const primary = node.parentId === map.nodes[0].id
  return (
    <div className="mm-tune scroller">
      <section>
        <div className="mm-tune-title">分组与概要</div>
        {node.parentId && (
          <button className="mm-action" onClick={insertParent} aria-keyshortcuts="Control+Enter Meta+Enter">
            <GitMerge />
            插入父节点
          </button>
        )}
        <Switch label="框选整条分支" checked={!!value.region} onChange={(region) => patch({ region })} />
        <input
          className="field"
          aria-label="分支概要"
          placeholder="添加一句概要"
          key={value.summary}
          maxLength={180}
          defaultValue={value.summary}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const summary = e.target.value.trim() || undefined
            if (summary !== value.summary) patch({ summary })
          }}
        />
        {primary && (
          <>
            <Switch
              label="独立为自由主题"
              checked={!!value.floating}
              onChange={(floating) => patch({ floating })}
            />
            {value.position && (
              <button className="mm-action" onClick={() => patch({ position: undefined })}>
                <RotateCcw />
                恢复自动位置
              </button>
            )}
          </>
        )}
      </section>
      <section>
        <div className="mm-tune-title">跨节点关联</div>
        {ties.map(({ target: id, label: text }) => {
          const dest = map.nodes.find((n) => n.id === id)
          return (
            <div className="mm-field" key={id}>
              <button className="mm-theme-name" disabled={!dest} onClick={() => jump(id)}>
                <span className="cut">
                  {text && text + ' → '}
                  {dest ? shortTopic(dest.topic) : '节点已移除'}
                </span>
              </button>
              <ToolbarIcon
                label={'删除关联 ' + (dest?.topic ?? '')}
                onClick={() =>
                  patch({ ties: ties.length > 1 ? ties.filter((t) => t.target !== id) : undefined })
                }
              >
                <X />
              </ToolbarIcon>
            </div>
          )
        })}
        <select aria-label="关联目标" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">{candidates.length ? '选择目标节点' : '暂无可关联节点'}</option>
          {candidates.map((n) => (
            <option key={n.id} value={n.id}>
              {shortTopic(n.topic)}
            </option>
          ))}
        </select>
        {target && (
          <input
            className="field"
            placeholder="关系名称（可选）"
            aria-label="关系名称"
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        )}
        <button
          className="mm-action"
          disabled={!candidates.some((n) => n.id === target) || ties.length >= 30}
          onClick={() => {
            patch({ ties: [...ties, { target, label: label.trim() }] })
            setTarget('')
            setLabel('')
          }}
        >
          <Plus />
          添加关联线
        </button>
      </section>
      {node.parentId && (
        <section>
          <div className="mm-tune-title">
            {primary ? '整条分支连线' : '连到上级的线'}
            <ToolbarIcon
              label="重置分支连线"
              onClick={() =>
                patch({
                  weight: undefined,
                  color: undefined,
                  end: undefined,
                  line: undefined,
                  dash: undefined,
                })
              }
            >
              <RotateCcw />
            </ToolbarIcon>
          </div>
          <Ink title="分支颜色" color={value.color} apply={(color) => patch({ color })} />
          <Strokes value={value} patch={patch} />
        </section>
      )}
    </div>
  )
}
