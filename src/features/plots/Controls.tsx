import { ChartColumn, ChartColumnIncreasing, ChartLine, ChartScatter, ChartCandlestick } from 'lucide-react'
import { plotSeriesLimit, type PlotKind, type PlotTable } from './data'
import { axisLabels, type ScientificPlot } from './model'
import { isDistribution, kinds, maxLabel, palettes } from './options'

const icons = {
  line: ChartLine,
  scatter: ChartScatter,
  bar: ChartColumn,
  box: ChartCandlestick,
  histogram: ChartColumnIncreasing,
}
type Edit = (changes: Partial<ScientificPlot>) => void

export function KindPicker({ current, choose }: { current: PlotKind; choose: (kind: PlotKind) => void }) {
  return (
    <div className="plot-kinds segments" role="group" aria-label="图形类型">
      {(Object.keys(kinds) as PlotKind[]).map((kind) => {
        const Icon = icons[kind]
        return (
          <button key={kind} aria-pressed={kind === current} onClick={() => choose(kind)}>
            <Icon />
            {kinds[kind]}
          </button>
        )
      })}
    </div>
  )
}

export function Controls({ plot, table, change }: { plot: ScientificPlot; table: PlotTable; change: Edit }) {
  const { kind, ys, x, error, logX, logY } = plot
  const { numeric, headers } = table
  const dist = isDistribution(kind),
    continuous = kind === 'line' || kind === 'scatter'
  const columns = numeric.filter((s) => dist || s !== x)
  const errors = columns.filter((s) => !ys.includes(s))
  const labels = axisLabels(plot)
  const colors = palettes[plot.palette]
  function toggle(name: string) {
    const next = ys.includes(name) ? ys.filter((s) => s !== name) : [...ys, name]
    change({ ys: next, error: next.length === 1 && !next.includes(error ?? '') ? error : undefined })
  }
  function toggleField(label: string, key: 'logX' | 'logY' | 'fit' | 'grid' | 'legend' | 'markers') {
    return (
      <label className="row">
        <input type="checkbox" checked={!!plot[key]} onChange={() => change({ [key]: !plot[key] })} />
        {label}
      </label>
    )
  }
  return (
    <section className="plot-controls scroller" aria-label="绘图设置">
      <section>
        <h3>数据列</h3>
        {!dist && (
          <label className="plot-option">
            横轴
            <select
              aria-label="横轴列"
              value={x}
              onChange={(e) => {
                const value = e.target.value
                change({
                  x: value,
                  ys: ys.filter((s) => s !== value),
                  error: error === value ? undefined : error,
                  logX: !!logX && numeric.includes(value),
                })
              }}
            >
              {(kind === 'scatter' ? numeric : headers).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'histogram' ? (
          <>
            <label className="plot-option">
              样本
              <select
                aria-label="样本列"
                value={ys[0] ?? ''}
                onChange={(e) => change({ ys: [e.target.value] })}
              >
                {columns.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label className="plot-option">
              分箱数
              <select
                aria-label="分箱数"
                value={plot.bins}
                onChange={(e) => change({ bins: Number(e.target.value) })}
              >
                <option value={0}>自动</option>
                {Array.from({ length: 99 }, (_, i) => (
                  <option key={i}>{i + 2}</option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <>
            <div className="plot-y">
              <span>{dist ? '样本' : '纵轴'}</span>
              <div className="scroller" role="group" aria-label={dist ? '样本列' : '纵轴列'}>
                {columns.map((s) => (
                  <label className="row" key={s}>
                    <input
                      type="checkbox"
                      checked={ys.includes(s)}
                      disabled={!ys.includes(s) && ys.length >= plotSeriesLimit}
                      onChange={() => toggle(s)}
                    />
                    <span>{s}</span>
                    {ys.includes(s) && <i style={{ background: colors[ys.indexOf(s)] }} />}
                  </label>
                ))}
                {!columns.length && <span className="red">需要更多数值列</span>}
              </div>
            </div>
            {!dist && ys.length === 1 && errors.length > 0 && (
              <label className="plot-option">
                误差 ±
                <select
                  aria-label="绝对误差列"
                  value={error ?? ''}
                  onChange={(e) => change({ error: e.target.value || undefined })}
                >
                  <option value="">无</option>
                  {errors.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <div className="plot-checks">
          {continuous && numeric.includes(x) && toggleField('X 对数', 'logX')}
          {(continuous || kind === 'box') && toggleField('Y 对数', 'logY')}
          {kind === 'scatter' && ys.length === 1 && !logX && !logY && toggleField('线性拟合', 'fit')}
        </div>
      </section>
      <section>
        <h3>图题与坐标</h3>
        {(['title', 'xLabel', 'yLabel'] as const).map((key, i) => (
          <label className="plot-option" key={key}>
            {['图题', 'X 轴', 'Y 轴'][i]}
            <input
              aria-label={['图题', '横轴标题', '纵轴标题'][i]}
              maxLength={maxLabel}
              value={plot[key]}
              placeholder={[undefined, labels.x, labels.y][i] || '留空'}
              onChange={(e) => change({ [key]: e.target.value })}
            />
          </label>
        ))}
      </section>
      <section>
        <h3>版式</h3>
        <label className="plot-option">
          图宽
          <select
            aria-label="图宽"
            value={plot.width}
            onChange={(e) => change({ width: e.target.value === '85' ? 85 : 180 })}
          >
            <option value={85}>单栏 · 85 mm</option>
            <option value={180}>双栏 · 180 mm</option>
          </select>
        </label>
        <label className="plot-option">
          比例
          <select
            aria-label="画布比例"
            value={plot.ratio}
            onChange={(e) => change({ ratio: e.target.value as ScientificPlot['ratio'] })}
          >
            {['4:3', '3:2', '16:9'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="plot-option">
          字体
          <select
            aria-label="绘图字体"
            value={plot.font}
            onChange={(e) => change({ font: e.target.value === 'sans' ? 'sans' : 'serif' })}
          >
            <option value="sans">无衬线</option>
            <option value="serif">衬线</option>
          </select>
        </label>
        <label className="plot-option">
          配色
          <span className="plot-palette" aria-hidden>
            {colors.slice(0, 3).map((color) => (
              <i key={color} style={{ background: color }} />
            ))}
          </span>
          <select
            aria-label="配色"
            value={plot.palette}
            onChange={(e) => change({ palette: e.target.value as ScientificPlot['palette'] })}
          >
            {Object.keys(palettes).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <div className="plot-checks">
          {toggleField('网格', 'grid')}
          {!dist &&
            (ys.length > 1 || (plot.yLabel && plot.yLabel !== ys[0])) &&
            toggleField('图例', 'legend')}
          {kind === 'line' && toggleField('标记', 'markers')}
        </div>
      </section>
    </section>
  )
}
