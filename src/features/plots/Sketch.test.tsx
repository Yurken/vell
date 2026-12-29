import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { Sketch } from './Sketch'

function render(seed: string, color = '#234567', d = 'M100,50L300,50L300,180') {
  return renderToStaticMarkup(
    <svg viewBox="0 0 1000 600">
      <g strokeDasharray="8 6">
        <Sketch d={d} color={color} seed={seed} />
      </g>
    </svg>,
  )
}

test('手绘使用稳定的节点或连线标识，换色不改变笔迹', () => {
  const first = render('连接 1')
  expect(render('连接 1')).toBe(first)
  expect(render('连接 1', '#123456')).toBe(first.replace('#234567', '#123456'))
  expect(render('连接 2')).not.toBe(first)
  expect(first).toContain('M100 50 C')
  expect(first).toContain('300 180')
  expect(first).toContain('stroke-width="1.7"')
  expect(first).toContain('fill="none"')
  expect(first.match(/stroke-dasharray/g)).toHaveLength(1)
  expect(first).not.toMatch(/vector-effect|canvas|style=|NaN|Infinity/)
})

test('服务端无需 DOM 即可生成闭合边框与贝塞尔路径，空路径不渲染', () => {
  expect(render('框', '#123456', 'M10 20H120V200H10Z')).toContain('<path')
  expect(render('弧', '#123456', 'M10 20C0 10 80 80 90 10')).toContain('90 10')
  expect(render('空', '#123456', '')).not.toContain('<path')
})
