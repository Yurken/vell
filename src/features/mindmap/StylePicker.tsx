import { Fragment } from 'react'
import { Check } from 'lucide-react'
import { mindLayouts, mindStyleIds, type MindLayout } from '../../shared/model'
import { MiniMap } from './MiniMap'
import { presets, type Appearance } from './styles'

export const layoutNames = { side: '双向', right: '向右', left: '向左', down: '向下' }

const sections = [
  { label: '经典', styles: mindStyleIds.filter((id) => !presets[id].sketch) },
  { label: '手绘', styles: mindStyleIds.filter((id) => presets[id].sketch) },
]

function LayoutIcon({ layout }: { layout: MindLayout }) {
  const side = layout === 'side'
  return (
    <svg width="28" height="20" viewBox="0 0 28 20" fill="currentColor" aria-hidden>
      {layout === 'down' ? (
        <>
          <path d="M14 6v4M4 14v-4h20v4M14 10v4" stroke="currentColor" fill="none" strokeWidth="1.4" />
          <rect x="9" y="1" width="10" height="6" rx="2" />
          {[1, 11, 21].map((x) => (
            <rect key={x} x={x} y="13" width="6" height="4.5" rx="1.5" />
          ))}
        </>
      ) : (
        <>
          <rect x={side ? 10 : layout === 'left' ? 18 : 1} y="7" width={side ? 8 : 9} height="6" rx="2" />
          {(side ? [false, true] : [layout === 'left']).map((left) => (
            <g key={String(left)} transform={left ? 'translate(28 0) scale(-1 1)' : undefined}>
              <path
                d={side ? 'M18 10h2M23 4h-3v12h3' : 'M9 10h6M19 4h-4v12h4'}
                stroke="currentColor"
                fill="none"
                strokeWidth="1.4"
              />
              {[2, 14].map((y) => (
                <rect key={y} y={y} x={side ? 22 : 18} width={side ? 6 : 9} height="4" rx="1.5" />
              ))}
            </g>
          ))}
        </>
      )}
    </svg>
  )
}

export function StylePicker({
  value,
  onChange,
}: {
  value: Appearance
  onChange: (next: Appearance) => void
}) {
  return (
    <>
      <div className="mm-layouts" role="group" aria-label="导图布局">
        {mindLayouts.map((layout) => (
          <button
            key={layout}
            type="button"
            aria-pressed={value.layout === layout}
            onClick={() => onChange({ ...value, layout })}
          >
            <LayoutIcon layout={layout} />
            {layoutNames[layout]}
          </button>
        ))}
      </div>
      <div className="mm-presets scroller" role="group" aria-label="导图风格">
        {sections.map(({ label, styles }) => (
          <Fragment key={label}>
            <div className="mm-preset-title">{label}</div>
            {styles.map((style) => (
              <button
                key={style}
                type="button"
                aria-pressed={value.style === style}
                onClick={() => onChange({ ...value, style })}
              >
                <MiniMap value={{ style, layout: value.layout }} />
                <span>{presets[style].name}</span>
                {style === value.style && <Check aria-hidden strokeWidth={3} />}
              </button>
            ))}
          </Fragment>
        ))}
      </div>
    </>
  )
}
